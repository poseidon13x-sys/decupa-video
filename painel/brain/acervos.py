# -*- coding: utf-8 -*-
"""Acervos nomeados: vários conjuntos de takes decupados convivendo num projeto.

Fonte de verdade da nomeação. O painel manda o NOME que o editor digitou; só
este módulo sabe virar isso em nome de arquivo. Nada aqui toca mídia.

O mapa mora em `mem["acervos"]`, na RAIZ do vibe_projeto.json — fora de
`decupagens`, que é um namespace homogêneo de strings de caminho (diretor.py e
audio_acabamento.py normalizam ele em laço, e um dict ali viraria str(dict)).
O ponteiro do acervo ativo continua sendo `decupagens.movimento`: é ele que dá a
retrocompatibilidade com todo o código que já existe.
"""
import hashlib
import json
import os
import re
import shutil
import time
import unicodedata

PREFIXO = "ACERVO_"
SUFIXO = "_manifest.json"
LIMITE_SLUG = 60

# Versão do FORMATO do manifesto de acervo, como a memória do painel e o Diretor
# já fazem com `schema_version`. 1 = tudo que o editor tem hoje no disco (os 20
# manifestos medidos NÃO trazem o campo); 2 = pode trazer `conteudo`.
# Manifesto sem o campo é versão 1 — ver `versao_do_manifesto`.
MANIFESTO_SCHEMA = 2

# Receita da impressão de conteúdo. Vive no valor gravado ("1:<hex>") pra que uma
# receita futura seja reconhecível sem re-hashear nada.
IMPRESSAO_VERSAO = 1
IMPRESSAO_BYTES = 1024 * 1024

# Campos que têm DONO: `fundir` resolve nominalmente, ou quem chama resolve em
# volta dela. Todo o resto é campo desconhecido (ou futuro) e passa pela regra de
# preservação — é o que impede o descarte calado.
# `perfil_decupagem` é o caso de dono externo: `_combinar_perfis_decupagem` do
# pipeline junta os dois lados logo depois da fusão. Sem ele nesta lista, toda
# soma de rodadas com perfis diferentes (o motivo de aquela função existir)
# gritaria um conflito falso na cara do editor.
CAMPOS_TRATADOS = frozenset((
    "takes", "lixo", "originais", "proxies", "resolucoes", "orientacoes",
    "conteudo", "sequencia", "originais_dir", "entrada", "movimento",
    "anotacoes", "acervo_nome", "schema_version", "perfil_decupagem",
))


def slug(nome):
    """'Formatura Exemplo' -> 'formatura-exemplo'. Vazio/sem letra -> 'acervo'.
    Teto de 60: nome gigante viraria caminho acima do MAX_PATH do Windows e a
    falha só apareceria no fim da decupagem, depois de horas de GPU."""
    txt = unicodedata.normalize("NFKD", str(nome or ""))
    txt = "".join(c for c in txt if not unicodedata.combining(c))
    txt = re.sub(r"[^a-zA-Z0-9]+", "-", txt).strip("-").lower()
    return txt[:LIMITE_SLUG].strip("-") or "acervo"


def nome_arquivo(nome, mapa, pasta=None):
    """Nome do manifesto pro acervo `nome`. Reusa o registro se já existe; dois
    NOMES diferentes com o mesmo slug ganham sufixo _02, _03 (o nome de exibição
    nunca muda — vive na chave do mapa e em `acervo_nome` dentro do arquivo).

    Com `pasta`, checa também o disco: se o vibe_projeto.json se perdeu ou a pasta
    veio copiada de outro projeto, o mapa não conhece os manifestos que estão lá e
    devolver um nome ocupado faria a decupagem seguinte sobrescrevê-lo."""
    mapa = mapa or {}
    nome = str(nome or "").strip()
    if nome in mapa:
        return mapa[nome]
    base = slug(nome)
    usados = set(mapa.values())
    cand = PREFIXO + base + SUFIXO
    n = 2
    while cand in usados or (pasta and os.path.exists(os.path.join(pasta, cand))):
        cand = PREFIXO + base + "_%02d" % n + SUFIXO
        n += 1
    return cand


def _ler_mem(pasta):
    """Lê a memória do painel -> (caminho, dados, veio_do_bak).

    Divergência DELIBERADA do decupar_pipeline: ele só olha o .bak quando o
    principal existe e está ilegível; aqui o .bak vale também quando o principal
    sumiu. Este arquivo guarda a memória inteira do painel (identidade, grade,
    fila, ajustes) e nada aqui cria projeto do zero — então apagar o
    vibe_projeto.json NÃO reseta o projeto, o .bak volta.

    `veio_do_bak` sobe até o _escrever: enquanto o backup for a única cópia boa,
    ele não pode ser aposentado antes de a gravação nova ter dado certo."""
    mp = os.path.join(pasta, "vibe_projeto.json")
    for cand in (mp, mp + ".bak"):
        try:
            with open(cand, encoding="utf-8") as fh:
                dado = json.load(fh)
        except Exception:
            continue
        # json.load aceita null/[]/"texto": sem esta guarda o .get seguinte
        # estouraria AttributeError em vez de cair no .bak
        if isinstance(dado, dict):
            return mp, dado, cand != mp
    return mp, {}, False


def ler_mapa(pasta):
    """{nome de exibição: caminho do manifesto}. Vazio se não há nada."""
    _, mem, _ = _ler_mem(pasta)
    ac = mem.get("acervos")
    return dict(ac) if isinstance(ac, dict) else {}


def _com_trava(mp, fn):
    """Roda fn() com trava EXCLUSIVA entre processos sobre a memória `mp`.

    O read-modify-write da memória do projeto (ler tudo, mexer, gravar tudo) NÃO
    é atômico: dois escritores que leem o mesmo estado e gravam em paralelo — o
    pipeline em Python e o painel salvando a cada 800 ms, ou dois Python —
    perdiam uma atualização inteira, sem erro (item 2.6 do QA, provado por dois
    processos). A trava serializa isso; quem chama RE-LÊ dentro dela, pra fundir
    sobre o que o outro acabou de gravar, não sobre o estado velho.

    Lock por arquivo `.lock` com O_EXCL (portável, cross-process no Windows). Se
    ficar presa (processo morto segurando), o teto de espera solta e segue sem
    ela — o pior caso volta a ser o lost update, melhor que travar o editor."""
    lock = mp + ".lock"
    limite = time.time() + 10
    fd = None
    while True:
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_RDWR)
            break
        except FileExistsError:
            if time.time() > limite:
                break
            time.sleep(0.02)
    try:
        return fn()
    finally:
        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass
            try:
                os.remove(lock)
            except OSError:
                pass


# Alias PÚBLICO da trava (spec FALAS D10): o livro de falas (`brain/falas/livro.py`)
# e o painel (`livro-falas.js::_comTrava`) usam o MESMO protocolo sobre o próprio
# arquivo deles — `.lock` com O_EXCL, teto 10 s, releitura dentro da trava.
com_trava = _com_trava


def registrar_acervo_fala(pasta, nome):
    """Acervo de FALA da seleção (spec FALAS D6): manifesto mínimo
    `{schema, acervo_nome, origem_takes:"fala", takes:[], lixo:[], anotacoes:{}}`
    registrado em `mem.acervos` SEM virar o movimento ativo (`ativar=False`).
    Idempotente: nome já registrado devolve o caminho que existe. -> caminho."""
    pasta = os.path.abspath(str(pasta or "").strip())
    nome = str(nome or "").strip()
    if not pasta or not nome:
        raise ErroDeAcervo("escreva um nome para o acervo de fala")
    mapa = ler_mapa(pasta)
    if nome in mapa:
        existente = mapa[nome]
        caminho = existente if os.path.isabs(existente) else os.path.join(pasta, existente)
        if os.path.exists(caminho):
            return caminho
    arquivo = nome_arquivo(nome, mapa, pasta)
    caminho = os.path.join(pasta, arquivo)
    if not os.path.exists(caminho):
        _escrever(caminho, {"schema": 1, "schema_version": MANIFESTO_SCHEMA,
                            "acervo_nome": nome, "origem_takes": "fala",
                            "takes": [], "lixo": [], "anotacoes": {}}, guardar_bak=False)
    registrar(pasta, nome, caminho, ativar=False)
    return caminho


def migrar(pasta, nome_projeto=""):
    """Projeto antigo (só `movimento`) ganha o mapa `acervos` apontando pro MESMO
    arquivo. NÃO renomeia, NÃO move, NÃO re-decupa. Idempotente.
    -> True se escreveu, False se não havia o que fazer."""
    mp = os.path.join(pasta, "vibe_projeto.json")

    def _fazer():
        _mp, mem, veio_do_bak = _ler_mem(pasta)   # leitura FRESCA sob a trava
        ac = mem.get("acervos")
        if isinstance(ac, dict) and ac:
            return False
        dec = mem.get("decupagens")
        if not isinstance(dec, dict):
            return False
        mov = dec.get("movimento")
        if not mov:
            return False
        nome = str(nome_projeto or "").strip() or "Decupagem"
        mem["acervos"] = {nome: _valor_caminho(pasta, str(mov))}
        _escrever(mp, mem, guardar_bak=not veio_do_bak)
        return True

    return _com_trava(mp, _fazer)


def registrar(pasta, nome, manifest_path, ativar=True):
    """Grava ``nome -> caminho`` no mapa da raiz.

    Por padrão mantém o comportamento histórico e aponta também o movimento
    ativo. Com ``ativar=False``, só registra: não cria nem altera o ponteiro.
    """
    # A primeira leitura fica FORA da trava de propósito: quem sincroniza dois
    # escritores precisa ter lido antes de a trava fechar (senão o segundo nunca
    # chega a ler e a trava vira deadlock). A leitura que VALE é a de dentro.
    mp, _m0, _b0 = _ler_mem(pasta)
    valor = _valor_caminho(pasta, manifest_path)
    nome = str(nome or "").strip()

    def _fazer():
        _mp, mem, veio_do_bak = _ler_mem(pasta)   # RE-LÊ fresco sob a trava
        mem.setdefault("versao", 1)
        ac = mem.get("acervos")
        if not isinstance(ac, dict):
            ac = mem["acervos"] = {}
        ac[nome] = valor
        if ativar:
            dec = mem.get("decupagens")
            if not isinstance(dec, dict):
                dec = mem["decupagens"] = {}
            dec["movimento"] = valor
        _escrever(mp, mem, guardar_bak=not veio_do_bak)

    _com_trava(mp, _fazer)


def resolver(nomes, mapa, pasta):
    """Nomes escolhidos -> caminhos absolutos existentes, NA ORDEM pedida.
    Acervo cujo arquivo sumiu é pulado (a UI avisa; a montagem não quebra)."""
    out = []
    for n in (nomes or []):
        base = (mapa or {}).get(n)
        if not base:
            continue
        p = base if os.path.isabs(base) else os.path.join(pasta, base)
        if os.path.exists(p):
            out.append(os.path.normpath(p))
    return out


def _valor_caminho(pasta, manifest_path):
    """Basename só quando o manifesto mora na própria pasta de trabalho (que é
    auto-contida: sobrevive à cópia/adoção pra outro lugar). Fora dela, o caminho
    como veio — basename ali viraria ponteiro pendurado que não resolve.

    normcase nos dois lados: abspath não normaliza caixa, e caminho vindo do
    painel com o drive em minúscula derrubaria a auto-contenção em silêncio."""
    p_abs = os.path.abspath(manifest_path)
    mesma = os.path.normcase(os.path.dirname(p_abs)) == os.path.normcase(os.path.abspath(pasta))
    return os.path.basename(p_abs) if mesma else manifest_path


def _escrever(caminho, dados, guardar_bak=True):
    """Atômico + .bak da versão anterior, como o _escrever_json_atomico do
    decupar_pipeline: os dois escritores do mesmo arquivo se comportam igual.

    `guardar_bak=False` quando o conteúdo veio do próprio .bak — copiar o
    principal (corrompido) por cima do único backup bom antes de o os.replace dar
    certo deixaria os dois lixo se a troca falhasse (PermissionError por handle
    aberto é rotina no Windows: painel CEP, antivírus).

    O .tmp leva o pid porque o decupar_pipeline usa o mesmo <arquivo>.tmp e os
    dois processos podem escrever ao mesmo tempo. Isso troca "arquivo corrompido"
    por, no pior caso, "um update perdido" — o lost update em si é intrínseco a
    ler-modificar-gravar sem trava e não vale o custo agora."""
    tmp = caminho + ".tmp.%d" % os.getpid()
    bak = caminho + ".bak"
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(dados, fh, ensure_ascii=False, indent=1)
        if guardar_bak and os.path.exists(caminho):
            try:
                shutil.copyfile(caminho, bak)
            except OSError:
                pass
        os.replace(tmp, caminho)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


class ErroDeAcervo(Exception):
    """Somar não pode continuar. A mensagem é escrita PRA O EDITOR ler no painel —
    em português, dizendo o que houve e o que ele pode fazer.

    Mora aqui junto da `fundir` que a levanta. O decupar_pipeline reexporta o nome:
    é dele que o painel e a suíte já importavam."""


def _norm_caminho(p):
    """Compara caminho, não decora: barra do Windows e caixa não distinguem arquivo."""
    return str(p or "").replace("\\", "/").rstrip("/").casefold()


def versao_do_manifesto(man):
    """De que versão é este manifesto. AUSÊNCIA = 1, dita aqui e não adivinhada
    por quem lê: os 20 manifestos que o editor tem no disco não trazem o campo e
    todos continuam válidos.

    Valor torto (texto, nulo, negativo — outra ferramenta, edição à mão) também
    cai em 1: "não sei dizer" é a versão mais antiga, nunca um erro que derruba a
    leitura de um acervo de 8 mil takes."""
    if not isinstance(man, dict):
        return 1
    valor = man.get("schema_version")
    if isinstance(valor, bool):
        return 1
    try:
        n = int(valor)
    except (TypeError, ValueError):
        return 1
    return n if n >= 1 else 1


def impressao_de_conteudo(caminho):
    """Impressão do CONTEÚDO de um arquivo de mídia -> "1:<sha256>", ou "" se a
    mídia não está ao alcance.

    O que entra: o tamanho exato em bytes e o sha256 do primeiro mega.

    O que NÃO entra, de propósito:
    - o caminho. Letra de drive muda e nome de pasta não (lei da casa): uma
      impressão com o caminho dentro mudaria em todo religamento D:->I: e o
      acervo inteiro pareceria material novo.
    - o mtime. Copiar o cartão pro disco mexe nele sem mexer no conteúdo, e o
      `chave_cache` da cor pode usar mtime porque ali a chave é de CACHE (errar
      só recalcula); aqui ela descreve o material.

    Primeiro mega e não o arquivo todo porque são dezenas de GB por evento. Junto
    do tamanho exato ele separa dois C0001 de cartões diferentes: o começo do
    arquivo já é dado de vídeo, não cabeçalho fixo de câmera.

    Isto é campo ADITIVO. Ninguém chaveia nada por ele: a identidade do take
    continua sendo arquivo + ponto de entrada."""
    p = str(caminho or "")
    if not p:
        return ""
    try:
        tamanho = os.path.getsize(p)
        soma = hashlib.sha256()
        soma.update(("%d\n" % tamanho).encode("ascii"))
        with open(p, "rb") as fh:
            soma.update(fh.read(IMPRESSAO_BYTES))
    except (OSError, ValueError):
        # drive desconectado, arquivo em uso, caminho acima do MAX_PATH: a
        # decupagem NÃO pode morrer por causa de um campo aditivo. Sem impressão.
        return ""
    return "%d:%s" % (IMPRESSAO_VERSAO, soma.hexdigest())


def carimbar(dados_man):
    """Carimba no manifesto os dois campos aditivos: `schema_version` e a
    impressão de conteúdo de cada original (mapa `conteudo`, chaveado por `src`
    — a MESMA chave de `originais`, `proxies` e `resolucoes`).

    Não encosta em take nenhum: a identidade (arquivo + entrada) sai igual à que
    entrou. Original fora de alcance fica de fora do mapa em vez de entrar com
    valor falso; impressão que já estava lá é mantida (o acervo lembra do
    material mesmo com o disco desconectado)."""
    if not isinstance(dados_man, dict):
        return dados_man
    dados_man["schema_version"] = MANIFESTO_SCHEMA
    anterior = dados_man.get("conteudo")
    conteudo = dict(anterior) if isinstance(anterior, dict) else {}
    for src, caminho in (dados_man.get("originais") or {}).items():
        impressao = impressao_de_conteudo(caminho)
        if impressao:
            conteudo[str(src)] = impressao
    dados_man["conteudo"] = conteudo
    return dados_man


def _fundir_desconhecidos(destino, doador, doador_vence, achados):
    """Campo que `fundir` não trata nominalmente NÃO pode sumir.

    O que só existe num dos lados entra. Onde os dois têm valor diferente, o lado
    que vence é sempre o do acervo VELHO — e o nome do campo entra em `achados`
    pra ser relatado."""
    for chave, valor in (doador or {}).items():
        if chave in CAMPOS_TRATADOS:
            continue
        if chave not in destino:
            destino[chave] = valor
            continue
        if destino[chave] == valor:
            continue
        achados.append(str(chave))
        if doador_vence:
            destino[chave] = valor


def _herdar_perfil(destino, doador):
    """`perfil_decupagem` que só um lado tem entra no resultado.

    O campo tem dono externo (`_combinar_perfis_decupagem`, que o pipeline roda em
    volta da fusão e que junta os dois lados), e é por isso que ele está em
    `CAMPOS_TRATADOS` — sem isso, toda soma de rodadas com perfis diferentes
    gritaria conflito falso. Mas a biblioteca funde SEM esse dono do lado: lá,
    perfil que só um dos manifestos tinha sumia calado. Com dois lados, o velho
    fica e quem tem o dono decide."""
    if (isinstance(doador.get("perfil_decupagem"), dict)
            and not isinstance(destino.get("perfil_decupagem"), dict)):
        destino["perfil_decupagem"] = doador["perfil_decupagem"]


def _relatar_fusao(achados, relato):
    """Fecha a conta do que a precedência decidiu. Com `relato`, entrega número e
    nomes a quem chamou; sem ele, fala alto — o que não some é justamente o que
    antes sumia calado."""
    campos = sorted(set(achados))
    if isinstance(relato, dict):
        relato["conflitos"] = len(achados)
        relato["campos"] = campos
        return
    if campos:
        print("AVISO acervo: o acervo guardado e a decupagem nova discordam em %d "
              "campo(s) (%s). Mantive o que o acervo já tinha."
              % (len(achados), ", ".join(campos)), flush=True)


def registrar_derivado_selecao(pasta, nome, referencias, modo="refazer"):
    """Registra um acervo leve composto só por referências de takes já vistos.

    Não toca mídia, não reanalisa e não muda ``decupagens.movimento``. O lock da
    memória cobre a escolha do nome, a soma e o registro, sempre relendo dentro
    da região crítica. Tanto o manifesto quanto a memória mantêm ``.bak``.
    """
    pasta_bruta = str(pasta or "").strip()
    nome = str(nome or "").strip()
    modo = str(modo or "refazer").strip().lower()
    if not pasta_bruta or not nome:
        raise ErroDeAcervo("escreva um nome para criar o acervo da seleção")
    pasta = os.path.abspath(pasta_bruta)
    if modo not in ("somar", "refazer"):
        raise ErroDeAcervo("escolha se quer somar, refazer ou usar outro nome")
    if not isinstance(referencias, list) or not referencias:
        raise ErroDeAcervo("marque pelo menos um take antes de criar o acervo")
    mp = os.path.join(pasta, "vibe_projeto.json")

    def _chave(ref):
        return (str(ref.get("eventoIdOrigem", "")).casefold(),
                _norm_caminho(ref.get("orig")), int(ref.get("inFrame", -1)))

    def _deduplicar(itens):
        out, vistos = [], set()
        for ref in itens:
            if not isinstance(ref, dict):
                continue
            try:
                chave = _chave(ref)
            except (TypeError, ValueError):
                continue
            if chave in vistos:
                continue
            vistos.add(chave)
            out.append(dict(ref))
        return out

    def _fazer():
        _mp, mem, veio_do_bak = _ler_mem(pasta)
        mem.setdefault("versao", 1)
        mapa = mem.get("acervos")
        if not isinstance(mapa, dict):
            mapa = mem["acervos"] = {}
        valor = nome_arquivo(nome, mapa, pasta)
        caminho = valor if os.path.isabs(valor) else os.path.join(pasta, valor)
        anteriores = []
        if modo == "somar" and nome in mapa:
            try:
                with open(caminho, encoding="utf-8") as fh:
                    antigo = json.load(fh)
            except (OSError, ValueError, TypeError) as exc:
                raise ErroDeAcervo(
                    "não consegui abrir esse acervo para somar; use refazer ou outro nome"
                ) from exc
            if not isinstance(antigo, dict) or antigo.get("derivado_assunto") is not True \
                    or not isinstance(antigo.get("referencias"), list):
                raise ErroDeAcervo(
                    "só consigo somar a outro acervo criado com seleção; use refazer ou outro nome"
                )
            anteriores = antigo["referencias"]
        juntas = _deduplicar(anteriores + referencias)
        if not juntas:
            raise ErroDeAcervo("não encontrei take válido nessa seleção")
        derivado = {
            "schema": 1,
            "acervo_nome": nome,
            # O leitor atual materializa este contrato genérico por esta marca.
            # A marca específica permite separar a origem sem duplicar catálogo.
            "derivado_assunto": True,
            "derivado_selecao": True,
            "referencias": juntas,
            "takes": [],
            "lixo": [],
        }
        _escrever(caminho, derivado, guardar_bak=True)
        mapa[nome] = _valor_caminho(pasta, caminho)
        _escrever(mp, mem, guardar_bak=not veio_do_bak)
        return {"nome": nome, "manifesto": caminho, "referencias": len(juntas)}

    return _com_trava(mp, _fazer)


def fundir(velho, novo, relato=None):
    """Acervo existente + decupagem nova -> manifesto único (modo 'somar').

    Arquivo que JÁ está no acervo é pulado inteiro (não duplica take nem descarta
    o que o editor já curou). -> (manifesto fundido, [src pulados]).

    Mora aqui, e não no decupar_pipeline, porque a biblioteca de acervos também
    funde: o pipeline arrasta numpy e a visão inteira só pra importar isto.

    O XML do acervo é DERIVADO deste resultado, nunca gravado antes dele: quem
    grava a entrega da decupagem é `decupar_pipeline._gravar_entrega`, e quem
    grava na biblioteca é `biblioteca.exportar`. Os dois chamam a fusão primeiro
    e só então projetam o manifesto em XMEML — senão `ACERVO_<slug>.xml` reflete
    só a decupagem NOVA enquanto o manifesto ao lado lista o acervo inteiro.

    CAMPO NOVO no manifesto não desaparece mais aqui. Quem tem regra própria está
    em `CAMPOS_TRATADOS`; todo o resto é preservado, e quando os dois lados
    discordam do valor a PRECEDÊNCIA É DO ACERVO VELHO — ele é a curadoria de
    meses, ele já é o esqueleto do resultado (`out = dict(velho)`) e ele já ganha
    em `sequencia`, `originais_dir`, `entrada` e `acervo_nome`. Uma segunda regra
    em sentido contrário seria imprevisível pro editor. Cada vez que ela age, o
    nome do campo é relatado: `relato` (dict) recebe `conflitos` e `campos`; sem
    ele, sai um AVISO na saída. Antes disso o campo sumia calado."""
    # manifesto velho que não é objeto (lista, string — outra ferramenta, edição
    # à mão) estouraria AttributeError no `.get` logo abaixo e viraria traceback
    # no painel. `velho or {}` não pega: uma lista não-vazia é truthy e passa.
    if velho and not isinstance(velho, dict):
        raise ErroDeAcervo(
            "o acervo guardado está num formato que não reconheço (esperava um "
            "objeto). Nada foi somado — refaça o acervo do zero se ele estiver torto.")
    velho = velho or {}
    achados = []
    versao = max(versao_do_manifesto(velho), versao_do_manifesto(novo))
    if not velho.get("takes") and not velho.get("originais"):
        # acervo sem conteúdo: somar == refazer. Mas o nome de exibição é do
        # acervo, não da decupagem — sobrevive mesmo com o conteúdo zerado.
        vazio = dict(novo)
        # aqui a base é o NOVO, então quem corria risco de sumir calado era o
        # campo que só o velho tinha (o nome de exibição era a única exceção).
        _fundir_desconhecidos(vazio, velho, True, achados)
        vazio["schema_version"] = versao
        # Anotações pertencem ao manifesto de origem. Mesmo um acervo ainda sem
        # takes pode já conter decisões de assunto/fala que não podem sumir ao
        # somar uma rodada de Movimento vazia.
        if isinstance(velho.get("anotacoes"), dict) or isinstance(novo.get("anotacoes"), dict):
            from brain.assuntos_nomeados import mesclar_anotacoes
            vazio["anotacoes"] = mesclar_anotacoes(velho.get("anotacoes"), novo.get("anotacoes"))
        if velho.get("acervo_nome"):
            vazio["acervo_nome"] = velho["acervo_nome"]
        _herdar_perfil(vazio, velho)
        _relatar_fusao(achados, relato)
        return vazio, []

    # `originais` é chaveado por `src` (basename sem extensão), e `src` NÃO é único
    # entre pastas — dois cartões de câmera repetem C0001. O schema não representa
    # esse caso: fundir faria o take velho apontar pro arquivo novo. Recusa alto.
    v_orig = velho.get("originais") or {}
    n_orig = novo.get("originais") or {}
    colide = sorted(s for s, p in n_orig.items()
                    if s in v_orig and _norm_caminho(v_orig[s]) != _norm_caminho(p))
    if colide:
        raise ErroDeAcervo(
            "este acervo já tem arquivo(s) com o mesmo nome vindo(s) de outra pasta: "
            + ", ".join(colide[:8]) + ("..." if len(colide) > 8 else "")
            + ". Nada foi gravado. Como os nomes se repetem entre cartões, use "
            "acervos separados para este material (ou renomeie os arquivos).")

    # "o que já tenho" = chaves de `originais` MAIS o `src` dos takes/lixo já no
    # acervo. Manifesto legado tem `originais_dir` e NÃO tem `originais`: sem esta
    # segunda fonte, `ja_tem` ficava vazio, nada era pulado, e somar o MESMO
    # material 3x anexava o take 3 vezes.
    ja_tem = set(v_orig)          # sem colisão, src repetido == mesmo arquivo mesmo
    for chave in ("takes", "lixo"):
        for t in (velho.get(chave) or []):
            if isinstance(t, dict) and t.get("src"):
                ja_tem.add(t["src"])

    out = dict(velho)
    # `conteudo` (a impressão de conteúdo) entra na MESMA lista dos mapas
    # chaveados por `src`: mesma chave, mesma regra, zero chave nova.
    for chave in ("originais", "proxies", "resolucoes", "orientacoes", "conteudo"):
        juntos = dict(velho.get(chave) or {})
        juntos.update(novo.get(chave) or {})
        out[chave] = juntos
    out["sequencia"] = velho.get("sequencia") or novo.get("sequencia")
    out["originais_dir"] = velho.get("originais_dir") or novo.get("originais_dir", "")

    # take cujo `src` não resolve — nem entrada em `originais`, nem `originais_dir`
    # pra chutar a pasta — entraria offline no Premiere. Manifesto incoerente
    # (outra ferramenta, edição à mão): o take novo não-resolvível é deixado de
    # fora em vez de virar mídia perdida.
    tem_dir = bool(out["originais_dir"])
    merged_orig = out["originais"]

    def _resolvivel(src):
        return bool(src) and (src in merged_orig or tem_dir)

    def _novos(chave):
        return [t for t in (novo.get(chave) or [])
                if isinstance(t, dict) and t.get("src") not in ja_tem and _resolvivel(t.get("src"))]

    out["takes"] = list(velho.get("takes") or []) + _novos("takes")
    out["lixo"] = list(velho.get("lixo") or []) + _novos("lixo")
    # Metadados da entrada/movimento também fazem parte do manifesto normal.
    # O Movimento é dono dos limites; após somar, ``vazio`` descreve o conteúdo
    # FUNDIDO, não apenas uma das duas metades.
    entrada = velho.get("entrada") or novo.get("entrada")
    if isinstance(entrada, dict):
        out["entrada"] = dict(entrada)
    mov = {}
    if isinstance(velho.get("movimento"), dict):
        mov.update(velho["movimento"])
    if isinstance(novo.get("movimento"), dict):
        mov.update(novo["movimento"])
    if mov:
        if mov.get("estado") == "concluido":
            mov["vazio"] = not bool(out["takes"] or out["lixo"])
        out["movimento"] = mov
    # Campos de anotação são aditivos: fala e extensões futuras continuam lá;
    # assuntos são mesclados por UUID e suas ocorrências por orig+inFrame.
    if isinstance(velho.get("anotacoes"), dict) or isinstance(novo.get("anotacoes"), dict):
        from brain.assuntos_nomeados import mesclar_anotacoes
        out["anotacoes"] = mesclar_anotacoes(velho.get("anotacoes"), novo.get("anotacoes"))
    # o que foi pulado por já estar no acervo (pro painel dizer "arquivo repetido
    # foi pulado"): chave de `originais` que repete (acervo com originais mas sem
    # takes) UNIÃO `src` de take/lixo que repete (manifesto legado sem originais).
    pulados = sorted(
        set(s for s in n_orig if s in ja_tem) |
        {t.get("src") for chave in ("takes", "lixo")
         for t in (novo.get(chave) or [])
         if isinstance(t, dict) and t.get("src") in ja_tem})
    if velho.get("acervo_nome"):
        out["acervo_nome"] = velho["acervo_nome"]
    # o que a fusão não trata nominalmente: preservado, nunca descartado calado.
    _fundir_desconhecidos(out, novo, False, achados)
    _herdar_perfil(out, novo)
    # a versão do resultado é a mais nova das duas: ele carrega a UNIÃO dos campos,
    # então é pelo menos tão novo quanto o mais novo dos dois lados. Ficar com a do
    # velho seria um manifesto que carrega `conteudo` dizendo que não pode ter.
    out["schema_version"] = versao
    _relatar_fusao(achados, relato)
    return out, pulados
