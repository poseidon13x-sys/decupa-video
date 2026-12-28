"""Persistência aditiva dos assuntos nomeados no manifesto de origem (P2-C).

Este módulo não lê nem escreve disco: quem possui o manifesto decide quando o
publica. Assim, resultados de visão continuam candidatos neutros até a decisão
do editor e nenhum dado biométrico atravessa esta fronteira.
"""
from copy import deepcopy
import uuid


class ErroAssuntoNomeado(ValueError):
    """Entrada incompatível com o contrato de anotações do manifesto."""


_DECISOES = {"aprovado", "rejeitado"}
_BLOQUEADOS = {"embedding", "embeddings", "bbox", "foto", "fotos", "imagem", "imagens",
               "rosto", "rostos", "rostovencedor", "face"}


def _canon(valor):
    return str(valor or "").replace("\\", "/").rstrip("/").casefold()


def _sem_biometria(valor):
    """Remove somente chaves sensíveis conhecidas; campos futuros continuam vivos."""
    if isinstance(valor, list):
        return [_sem_biometria(item) for item in valor]
    if not isinstance(valor, dict):
        return deepcopy(valor)
    return {chave: _sem_biometria(item) for chave, item in valor.items()
            if str(chave).replace("_", "").replace("-", "").casefold() not in _BLOQUEADOS}


def _chave(evento, orig, frame):
    if not str(evento or "").strip() or not str(orig or "").strip():
        raise ErroAssuntoNomeado("ocorrência precisa de eventoIdOrigem e orig")
    if isinstance(frame, bool):
        raise ErroAssuntoNomeado("inFrame precisa ser um número inteiro")
    try:
        quadro = int(frame)
    except (TypeError, ValueError):
        raise ErroAssuntoNomeado("inFrame precisa ser um número inteiro")
    return (_canon(evento), _canon(orig), quadro)


def gerar_uuid(uuid_factory=None):
    """Gera o identificador persistente; a fábrica injetável deixa o teste estável."""
    valor = (uuid_factory or uuid.uuid4)()
    valor = str(valor).strip()
    if not valor:
        raise ErroAssuntoNomeado("não consegui criar o identificador do assunto")
    return valor


def _modelo(modelo):
    if not isinstance(modelo, dict):
        raise ErroAssuntoNomeado("modelo do assunto inválido")
    saida = {}
    for chave in ("id", "versao", "preprocessamento"):
        valor = modelo.get(chave)
        if not isinstance(valor, str) or not valor.strip():
            raise ErroAssuntoNomeado("modelo precisa de id, versao e preprocessamento")
        saida[chave] = valor.strip()
    return saida


def _hashes(referencias):
    if not isinstance(referencias, list) or not referencias:
        raise ErroAssuntoNomeado("informe ao menos uma referência SHA-256")
    out = []
    for referencia in referencias:
        valor = str(referencia or "").strip().lower()
        if len(valor) != 64 or any(c not in "0123456789abcdef" for c in valor):
            raise ErroAssuntoNomeado("referência precisa ser SHA-256")
        if valor not in out:
            out.append(valor)
    return out


def _anotacoes(manifesto):
    if not isinstance(manifesto, dict):
        raise ErroAssuntoNomeado("manifesto inválido")
    resultado = deepcopy(manifesto)
    anotacoes = resultado.get("anotacoes")
    if anotacoes is None:
        anotacoes = {}
    if not isinstance(anotacoes, dict):
        raise ErroAssuntoNomeado("anotações do manifesto inválidas")
    anotacoes = deepcopy(anotacoes)
    anotacoes["schema"] = 1
    assuntos = anotacoes.get("assuntos_nomeados")
    if assuntos is None:
        assuntos = {}
    if not isinstance(assuntos, dict):
        raise ErroAssuntoNomeado("assuntos nomeados inválidos")
    anotacoes["assuntos_nomeados"] = assuntos
    resultado["anotacoes"] = anotacoes
    return resultado, assuntos


def criar_assunto(manifesto, nome, tipo, modelo, referencias_sha256, uuid_factory=None):
    """Inclui um assunto novo e devolve ``(manifesto_novo, assunto_uuid)``."""
    nome = str(nome or "").strip()
    tipo = str(tipo or "").strip()
    if not nome or not tipo:
        raise ErroAssuntoNomeado("assunto precisa de nome e tipo")
    resultado, assuntos = _anotacoes(manifesto)
    assunto_uuid = gerar_uuid(uuid_factory)
    if assunto_uuid in assuntos:
        raise ErroAssuntoNomeado("identificador de assunto já existe")
    assuntos[assunto_uuid] = {
        "nome": nome, "tipo": tipo, "modelo": _modelo(modelo),
        "referencias_sha256": _hashes(referencias_sha256), "ocorrencias": [],
    }
    return resultado, assunto_uuid


def _evidencia(candidato):
    if not isinstance(candidato, dict):
        raise ErroAssuntoNomeado("candidato inválido")
    evento = candidato.get("eventoIdOrigem", candidato.get("eventoId"))
    orig = candidato.get("orig")
    if orig is None:
        raise ErroAssuntoNomeado("candidato sem orig")
    _, _, in_frame = _chave(evento, orig, candidato.get("inFrame"))
    saida = {"eventoIdOrigem": str(evento), "orig": str(orig).replace("\\", "/"),
             "inFrame": in_frame}
    for entrada, destino in (("outFrame", "outFrame"), ("score", "score"),
                              ("quadroJustificativa", "quadro"), ("quadro", "quadro"),
                              ("janelasVisiveis", "janelasVisiveis"),
                              ("janelasFps", "janelasFps"), ("metodo", "metodo")):
        if entrada in candidato:
            saida[destino] = deepcopy(candidato[entrada])
    # A cópia é deliberadamente por lista permitida: bbox, fotos e embeddings que
    # os comparadores usam só durante a busca nunca entram no manifesto.
    return saida


def _assunto(resultado, assunto_uuid):
    assuntos = resultado["anotacoes"]["assuntos_nomeados"]
    item = assuntos.get(str(assunto_uuid))
    if not isinstance(item, dict):
        raise ErroAssuntoNomeado("assunto não encontrado no manifesto")
    return item


def _timestamp(ocorrencia):
    for chave in ("decididoEm", "decisaoTs"):
        if chave in ocorrencia and ocorrencia[chave] is not None:
            valor = ocorrencia[chave]
            try:
                return (2, float(valor))
            except (TypeError, ValueError):
                return (1, str(valor))
    return (0, None)


def _decisao_vencedora(anterior, nova):
    """Decisão humana mais recente vence; operação nova desempata com honestidade."""
    a, n = anterior.get("decisao"), nova.get("decisao")
    if a not in _DECISOES:
        return nova
    if n not in _DECISOES:
        return anterior
    ta, tn = _timestamp(anterior), _timestamp(nova)
    if ta[0] and tn[0] and ta[0] == tn[0] and ta[1] != tn[1]:
        return nova if tn[1] > ta[1] else anterior
    return nova                         # sem data (ou empate), a ação posterior vence


def _mesclar_ocorrencia(anterior, nova):
    """Atualiza evidência da rodada sem apagar a decisão já tomada pelo editor."""
    resultado = deepcopy(anterior)
    resultado.update(deepcopy(nova))
    vencedora = _decisao_vencedora(anterior, nova)
    if vencedora.get("decisao") in _DECISOES:
        for chave in ("decisao", "decididoEm", "decisaoTs"):
            if chave in vencedora:
                resultado[chave] = deepcopy(vencedora[chave])
            else:
                resultado.pop(chave, None)
    return resultado


def registrar_candidatos(manifesto, assunto_uuid, candidatos, modelo=None, versao=None,
                         preprocessamento=None):
    """Registra/refaz evidência neutra; nunca cria nem troca uma decisão humana."""
    resultado, _ = _anotacoes(manifesto)
    assunto = _assunto(resultado, assunto_uuid)
    if modelo is not None:
        if isinstance(modelo, dict):
            assunto["modelo"] = _modelo(modelo)
        else:
            anterior = assunto.get("modelo") if isinstance(assunto.get("modelo"), dict) else {}
            assunto["modelo"] = _modelo({"id": str(modelo), "versao": versao or anterior.get("versao"),
                                          "preprocessamento": preprocessamento or anterior.get("preprocessamento")})
    existentes = assunto.get("ocorrencias")
    if not isinstance(existentes, list):
        raise ErroAssuntoNomeado("ocorrências do assunto inválidas")
    indice, ordem = {}, []
    for ocorrencia in existentes:
        if not isinstance(ocorrencia, dict):
            continue                         # legado torto não impede a rodada nova
        try:
            chave = _chave(ocorrencia.get("eventoIdOrigem"), ocorrencia.get("orig"), ocorrencia.get("inFrame"))
        except ErroAssuntoNomeado:
            ordem.append(deepcopy(ocorrencia)) # campo órfão/novo continua preservado
            continue
        # Refazer substitui candidatos neutros. Só decisões humanas continuam
        # quando o comparador deixa de devolver aquela ocorrência.
        if ocorrencia.get("decisao") in _DECISOES:
            indice[chave] = _sem_biometria(ocorrencia)
            ordem.append(chave)
    if not isinstance(candidatos, list):
        raise ErroAssuntoNomeado("candidatos inválidos")
    for candidato in candidatos:
        evidencia = _evidencia(candidato)
        chave = _chave(evidencia["eventoIdOrigem"], evidencia["orig"], evidencia["inFrame"])
        if chave in indice:
            indice[chave] = _mesclar_ocorrencia(indice[chave], evidencia)
        else:
            indice[chave] = evidencia
            ordem.append(chave)
    assunto["ocorrencias"] = [_sem_biometria(indice[x]) if isinstance(x, tuple) else _sem_biometria(x)
                              for x in ordem]
    return resultado


def refazer_candidatos(*args, **kwargs):
    """Nome explícito para o mesmo comportamento aditivo de uma nova rodada."""
    return registrar_candidatos(*args, **kwargs)


def aplicar_decisoes(manifesto, assunto_uuid, decisoes):
    """Aplica aprovado/rejeitado às ocorrências já encontradas, sem dados sensíveis."""
    resultado, _ = _anotacoes(manifesto)
    assunto = _assunto(resultado, assunto_uuid)
    ocorrencias = assunto.get("ocorrencias")
    if not isinstance(ocorrencias, list) or not isinstance(decisoes, list):
        raise ErroAssuntoNomeado("decisões ou ocorrências inválidas")
    indice = {}
    for pos, ocorrencia in enumerate(ocorrencias):
        if isinstance(ocorrencia, dict):
            try:
                indice[_chave(ocorrencia.get("eventoIdOrigem"), ocorrencia.get("orig"), ocorrencia.get("inFrame"))] = pos
            except ErroAssuntoNomeado:
                pass
    for decisao in decisoes:
        if not isinstance(decisao, dict) or decisao.get("decisao") not in _DECISOES:
            raise ErroAssuntoNomeado("decisão precisa ser aprovado ou rejeitado")
        evento = decisao.get("eventoIdOrigem", decisao.get("eventoId"))
        # Dentro de um único manifesto a UI pode ainda enviar só orig+inFrame.
        # A persistência, porém, continua v2: resolve somente se a ocorrência é
        # inequívoca e grava/conserva o eventoIdOrigem já existente.
        if evento is None:
            try:
                quadro = int(decisao.get("inFrame"))
            except (TypeError, ValueError):
                raise ErroAssuntoNomeado("inFrame precisa ser um número inteiro")
            candidatos = [k for k in indice if k[1:] == (_canon(decisao.get("orig")), quadro)]
            if len(candidatos) != 1:
                raise ErroAssuntoNomeado("decisão precisa indicar eventoIdOrigem")
            chave = candidatos[0]
        else:
            chave = _chave(evento, decisao.get("orig"), decisao.get("inFrame"))
        if chave not in indice:
            raise ErroAssuntoNomeado("decisão não corresponde a um candidato")
        nova = {"decisao": decisao["decisao"]}
        for campo in ("decididoEm", "decisaoTs"):
            if campo in decisao:
                nova[campo] = deepcopy(decisao[campo])
        pos = indice[chave]
        ocorrencias[pos] = _mesclar_ocorrencia(ocorrencias[pos], nova)
    assunto["ocorrencias"] = [_sem_biometria(ocorrencia) for ocorrencia in ocorrencias]
    return resultado


def renomear_assunto(manifesto, assunto_uuid, nome):
    resultado, _ = _anotacoes(manifesto)
    nome = str(nome or "").strip()
    if not nome:
        raise ErroAssuntoNomeado("nome do assunto não pode ficar vazio")
    _assunto(resultado, assunto_uuid)["nome"] = nome
    return resultado


def mesclar_assuntos(velhos, novos):
    """Funde por UUID, nunca pelo rótulo. Campos futuros desconhecidos sobrevivem."""
    resultado = deepcopy(velhos) if isinstance(velhos, dict) else {}
    if not isinstance(novos, dict):
        return resultado
    for assunto_uuid, novo in novos.items():
        if not isinstance(novo, dict):
            resultado.setdefault(assunto_uuid, deepcopy(novo))
            continue
        velho = resultado.get(assunto_uuid)
        if not isinstance(velho, dict):
            resultado[assunto_uuid] = _sem_biometria(novo)
            continue
        junto = deepcopy(velho)
        junto.update(deepcopy(novo))         # nome novo é a renomeação do mesmo UUID
        refs = list(velho.get("referencias_sha256") or [])
        refs.extend(x for x in (novo.get("referencias_sha256") or []) if x not in refs)
        if refs:
            junto["referencias_sha256"] = refs
        indice, ordem = {}, []
        for ocorrencia in list(velho.get("ocorrencias") or []) + list(novo.get("ocorrencias") or []):
            if not isinstance(ocorrencia, dict):
                ordem.append(deepcopy(ocorrencia)); continue
            try:
                chave = _chave(ocorrencia.get("eventoIdOrigem"), ocorrencia.get("orig"), ocorrencia.get("inFrame"))
            except ErroAssuntoNomeado:
                ordem.append(deepcopy(ocorrencia)); continue
            if chave not in indice:
                indice[chave] = deepcopy(ocorrencia); ordem.append(chave)
            else:
                indice[chave] = _mesclar_ocorrencia(indice[chave], ocorrencia)
        junto["ocorrencias"] = [indice[x] if isinstance(x, tuple) else x for x in ordem]
        resultado[assunto_uuid] = _sem_biometria(junto)
    return resultado


def mesclar_anotacoes(velhas, novas):
    """Merge aditivo usado por ACV.fundir; mantém fala e qualquer campo futuro."""
    resultado = deepcopy(velhas) if isinstance(velhas, dict) else {}
    if not isinstance(novas, dict):
        return resultado
    for chave, valor in novas.items():
        if chave == "assuntos_nomeados":
            resultado[chave] = mesclar_assuntos(resultado.get(chave), valor)
        elif isinstance(resultado.get(chave), dict) and isinstance(valor, dict):
            junto = deepcopy(resultado[chave]); junto.update(deepcopy(valor)); resultado[chave] = junto
        else:
            resultado[chave] = deepcopy(valor)
    resultado["schema"] = 1
    return resultado


def montar_indice_e_juntar(manifesto, evento_id, takes):
    """Anexa UUIDs ao modelo visual e relata ocorrências sem take, sem apagá-las."""
    anotacoes = (manifesto or {}).get("anotacoes") if isinstance(manifesto, dict) else None
    assuntos = (anotacoes or {}).get("assuntos_nomeados") if isinstance(anotacoes, dict) else {}
    indice, orfas = {}, []
    for assunto_uuid, assunto in (assuntos or {}).items():
        if not isinstance(assunto, dict):
            continue
        for ocorrencia in assunto.get("ocorrencias") or []:
            if not isinstance(ocorrencia, dict):
                continue
            try:
                chave = _chave(ocorrencia.get("eventoIdOrigem"), ocorrencia.get("orig"), ocorrencia.get("inFrame"))
            except ErroAssuntoNomeado:
                orfas.append({"assunto_uuid": assunto_uuid, "ocorrencia": deepcopy(ocorrencia)})
                continue
            indice.setdefault(chave, []).append(assunto_uuid)
    unidos, vistos = [], set()
    for take in takes or []:
        copia = deepcopy(take)
        try:
            chave = _chave(evento_id, copia.get("orig"), copia.get("inFrame"))
            vistos.add(chave)
            copia["assuntos"] = list(indice.get(chave, []))
        except ErroAssuntoNomeado:
            copia["assuntos"] = []
        unidos.append(copia)
    for chave, uuids in indice.items():
        if chave not in vistos:
            for assunto_uuid in uuids:
                orfas.append({"assunto_uuid": assunto_uuid, "eventoIdOrigem": chave[0],
                              "orig": chave[1], "inFrame": chave[2]})
    avisos = ["Há ocorrência de assunto sem take correspondente; ela foi preservada."] if orfas else []
    return {"indice": indice, "takes": unidos, "orfas": orfas, "orfãs": orfas, "avisos": avisos}


# Nomes curtos para os consumidores P3/P4 que só precisam do índice.
montar_indice = montar_indice_e_juntar
