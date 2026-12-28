# -*- coding: utf-8 -*-
"""Edge cases ADVERSARIAIS do lado Python da biblioteca de acervos.

Este arquivo tenta QUEBRAR: nome hostil, manifesto corrompido, sprite que
escapa da raiz, fusão que duplica take, fps que não é número. O que está
marcado `xfail(strict=True)` é DEFEITO CONFIRMADO — o teste afirma o
comportamento CORRETO, e vai virar XPASS (falha ruidosa) no dia em que o
conserto entrar, obrigando a remover o marcador.

O que passa liso é blindagem: são os invariantes que já estão bons e que a
próxima mudança não pode derrubar em silêncio.

NADA aqui toca a biblioteca real (~/Documents/VIBE Acervos) nem F:. Tudo
mora em tmp_path.
"""
import json
import os
import subprocess
import sys
import time

import pytest

from brain import acervos as ACV
from brain import biblioteca as B
from brain import formatos as FMT
from brain.editar import diretor as D

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(B.__file__)), "biblioteca.py")

TAKE = {"src": "P1", "in": 0, "out": 2, "pilha": "ouro",
        "sprite": "sprites/takes/P1_0.0.jpg"}
BASE = {"originais": {"P1": "F:/ev/P1.MOV"}, "proxies": {}, "resolucoes": {},
        "lixo": [], "takes": [dict(TAKE)]}


def _pasta(tmp_path, nome="trabalho", dados=None, sprites=("P1_0.0.jpg",)):
    """Pasta de trabalho mínima: manifesto + sprites. Sem XML de propósito —
    a exportação tem que aguentar a ausência dele."""
    p = tmp_path / nome
    (p / "sprites" / "takes").mkdir(parents=True, exist_ok=True)
    (p / "DECUPADO_OURO_manifest.json").write_text(
        json.dumps(BASE if dados is None else dados), encoding="utf-8")
    for s in sprites:
        (p / "sprites" / "takes" / s).write_bytes(b"jpg")
    return p


def _cli(pasta, nome, raiz, modo="refazer"):
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    return subprocess.run(
        [sys.executable, SCRIPT, "--pasta", str(pasta), "--manifesto",
         "DECUPADO_OURO_manifest.json", "--nome", nome, "--raiz", str(raiz),
         "--modo", modo],
        capture_output=True, text=True, encoding="utf-8", env=env)


# --------------------------------------------------------------------------
# PERDA DE DADOS
# --------------------------------------------------------------------------

def test_somar_sobre_acervo_ilegivel_nao_pode_apagar_o_que_ja_estava(tmp_path):
    """JSON truncado é rotina no Windows: lock do antivírus, drive de rede que
    caiu no meio da gravação, Premiere segurando o handle. Nenhum deles pode
    custar o acervo."""
    raiz = tmp_path / "lib"
    B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))
    alvo = raiz / "FEIRA" / "ACERVO_feira_manifest.json"
    alvo.write_text("{TRUNCADO", encoding="utf-8")      # o acervo bom fica ilegível

    nova = _pasta(tmp_path, "outra", dados={
        "originais": {"ZZ": "G:/outro/ZZ.MOV"}, "proxies": {}, "resolucoes": {},
        "lixo": [], "takes": [{"src": "ZZ", "in": 0, "out": 1, "pilha": "ouro"}]},
        sprites=())

    with pytest.raises((B.ErroDeAcervo, ValueError)):
        B.exportar(str(nova), "DECUPADO_OURO_manifest.json", "FEIRA",
                   str(raiz), modo="somar")
    assert alvo.read_text(encoding="utf-8") == "{TRUNCADO"   # intacto pro editor recuperar


def test_somar_sobre_acervo_ilegivel_avisa_e_nao_toca(tmp_path):
    """Companheiro do conserto: o acervo ilegível NÃO é substituído em silêncio —
    a exportação recusa com recado ao editor e o arquivo fica intacto pra ele
    recuperar."""
    raiz = tmp_path / "lib"
    B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))
    alvo = raiz / "FEIRA" / "ACERVO_feira_manifest.json"
    alvo.write_text("{TRUNCADO", encoding="utf-8")

    nova = _pasta(tmp_path, "outra", dados={
        "originais": {"ZZ": "G:/outro/ZZ.MOV"}, "proxies": {}, "resolucoes": {},
        "lixo": [], "takes": [{"src": "ZZ", "in": 0, "out": 1, "pilha": "ouro"}]},
        sprites=())
    with pytest.raises((B.ErroDeAcervo, ValueError)) as exc:
        B.exportar(str(nova), "DECUPADO_OURO_manifest.json", "FEIRA",
                   str(raiz), modo="somar")

    assert "ilegível" in str(exc.value).lower() or "ler" in str(exc.value).lower()
    assert alvo.read_text(encoding="utf-8") == "{TRUNCADO"   # nada foi tocado


# --------------------------------------------------------------------------
# CORRUPÇÃO SILENCIOSA
# --------------------------------------------------------------------------

def test_somar_manifesto_legado_sem_originais_nao_pode_duplicar_take(tmp_path):
    raiz = tmp_path / "lib"
    legado = _pasta(tmp_path, dados={
        "originais_dir": "F:/ev", "lixo": [],
        "takes": [{"src": "P1", "in": 0, "out": 2, "pilha": "ouro"}]}, sprites=())

    for _ in range(3):
        B.exportar(str(legado), "DECUPADO_OURO_manifest.json", "LEG",
                   str(raiz), modo="somar")

    d = json.loads((raiz / "LEG" / "ACERVO_leg_manifest.json").read_text(encoding="utf-8"))
    assert len(d["takes"]) == 1


def test_somar_legado_identifica_o_take_pelo_src(tmp_path):
    """Companheiro do conserto: mesmo sem `originais` (só `originais_dir`), a
    identidade do take cai no `src`, então somar o MESMO material 3x não
    multiplica — o take entra uma vez só."""
    raiz = tmp_path / "lib"
    legado = _pasta(tmp_path, dados={
        "originais_dir": "F:/ev", "lixo": [],
        "takes": [{"src": "P1", "in": 0, "out": 2, "pilha": "ouro"}]}, sprites=())
    for _ in range(3):
        B.exportar(str(legado), "DECUPADO_OURO_manifest.json", "LEG",
                   str(raiz), modo="somar")

    d = json.loads((raiz / "LEG" / "ACERVO_leg_manifest.json").read_text(encoding="utf-8"))
    assert len(d["takes"]) == 1
    assert {t["src"] for t in d["takes"]} == {"P1"}


def _projeto_com_sprite_fugitivo(tmp_path):
    """Geometria do escape: a pasta de trabalho é UM nível mais funda que o
    destino, então o mesmo '../../' relativo resolve em lugares diferentes na
    origem (existe) e no destino (não existe) — e a cópia sai da biblioteca.

      origem  tmp/a/b/trabalho + ../../FORA/NOVO.jpg -> tmp/a/FORA/NOVO.jpg  (existe)
      destino tmp/lib/TRAV     + ../../FORA/NOVO.jpg -> tmp/FORA/NOVO.jpg    (escapa)
    """
    pasta = _pasta(tmp_path, "a/b/trabalho", dados=dict(
        BASE, takes=[dict(TAKE, sprite="../../FORA/NOVO.jpg")]), sprites=())
    origem_fugitiva = tmp_path / "a" / "FORA"
    origem_fugitiva.mkdir(parents=True)
    (origem_fugitiva / "NOVO.jpg").write_bytes(b"jpg")
    return pasta, tmp_path / "lib", tmp_path / "FORA" / "NOVO.jpg"


def test_sprite_com_dot_dot_nao_pode_escrever_fora_da_biblioteca(tmp_path):
    """CONSERTADO junto do 2.2 (20/jul): o refresh de sprite do refazer passou a
    sobrescrever, o que tornou obrigatório confinar o alvo dentro do acervo —
    senão refazer clobbaria um vizinho. Um `sprite` com '../..' agora não escreve
    fora do destino: entra em `sprites_faltando` sem tocar o disco de fora."""
    pasta, raiz, fugitivo = _projeto_com_sprite_fugitivo(tmp_path)

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "TRAV", str(raiz))

    assert not fugitivo.exists(), "escreveu fora da raiz da biblioteca: %s" % fugitivo
    assert r["sprites"] == 0                           # nada entrou no acervo
    assert r["sprites_faltando"], "o sprite que escapou tem que ser reportado"


def test_o_escape_de_sprite_ao_menos_nunca_sobrescreve_arquivo_existente(tmp_path):
    """O confinamento (2.2, 20/jul) impede o escape de tocar qualquer arquivo
    fora do acervo — inclusive o manifesto de um vizinho. Antes o que segurava
    era só o `if os.path.exists(alvo): continue`; agora o caminho que escapa
    nem chega ao copyfile."""
    raiz = tmp_path / "lib"
    vizinho = raiz / "OUTRO"
    vizinho.mkdir(parents=True)
    (vizinho / "ACERVO_outro_manifest.json").write_text('{"takes":[]}', encoding="utf-8")

    pasta = _pasta(tmp_path, dados=dict(BASE, takes=[
        dict(TAKE, sprite="../OUTRO/ACERVO_outro_manifest.json")]), sprites=())
    alvo_da_vitima = tmp_path / "OUTRO"
    alvo_da_vitima.mkdir()
    (alvo_da_vitima / "ACERVO_outro_manifest.json").write_bytes(b"LIXO BINARIO")

    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "TRAV", str(raiz))

    assert (vizinho / "ACERVO_outro_manifest.json").read_text(encoding="utf-8") \
        == '{"takes":[]}'


def test_sprite_absoluto_precisa_ser_copiado_ou_reportado(tmp_path):
    """CONSERTADO junto do 2.2 (20/jul): sprite com caminho ABSOLUTO escapa do
    destino (o os.path.join descarta o destino quando o 2º termo é absoluto). O
    confinamento agora o barra e reporta em `sprites_faltando`, em vez de contar
    um sucesso mudo apontando pra um caminho da máquina antiga."""
    raiz = tmp_path / "lib"
    fora = tmp_path / "sprite_de_fora.jpg"
    fora.write_bytes(b"jpg")
    pasta = _pasta(tmp_path, dados=dict(
        BASE, takes=[dict(TAKE, sprite=str(fora).replace("\\", "/"))]), sprites=())

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "ABS", str(raiz))

    assert r["sprites"] == 1 or r["sprites_faltando"], \
        "nem copiou, nem avisou que não copiou"


def test_nome_vazio_nao_pode_virar_acervo_sem_nome(tmp_path):
    with pytest.raises((ValueError, B.ErroDeAcervo)):
        B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json", "   ",
                   str(tmp_path / "lib"))


def test_nome_so_de_simbolos_ainda_funila_mas_com_nome(tmp_path):
    """CONSERTADO o vazio (acima): '   ' e '' são recusados. '..' e '///' têm nome
    de EXIBIÇÃO não-vazio (o editor digitou algo), então ainda são aceitos e ainda
    caem na pasta 'acervo' — o funil de pasta continua, sem a perda do nome vazio."""
    raiz = tmp_path / "lib"
    destinos = {B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json",
                           n, str(raiz))["destino"]
                for n in ("..", "///", ".")}
    assert len(destinos) == 1                        # ainda o mesmo buraco
    assert os.path.basename(destinos.pop()) == "acervo"


def test_mesmo_nome_em_nfc_e_nfd_e_um_acervo_so(tmp_path):
    import unicodedata
    nfc = unicodedata.normalize("NFC", "Formatura Mônica")
    nfd = unicodedata.normalize("NFD", "Formatura Mônica")
    assert nfc != nfd                                 # bytes diferentes, leitura igual
    raiz = tmp_path / "lib"

    a = B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json", nfc, str(raiz))
    b = B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json", nfd, str(raiz))

    assert a["destino"] == b["destino"]
    assert b["substituiu"] is True


def _pasta_biblioteca_manual(raiz, nome_pasta, acervo_nome, dados=None, mtime=None):
    """Simula uma pasta de biblioteca PRÉ-26c2cf0: escrita À MÃO, sem passar
    por pasta_segura()/exportar(). É o ESTOQUE que já está no disco de
    instalações antigas — pasta_segura() só corrigiu a ESCRITA daqui pra
    frente; quem já tinha a pasta duplicada continua com ela."""
    pasta = raiz / nome_pasta
    pasta.mkdir(parents=True, exist_ok=True)
    corpo = dict(BASE if dados is None else dados)
    corpo["acervo_nome"] = acervo_nome
    manifesto = pasta / "ACERVO_formatura_manifest.json"
    manifesto.write_text(json.dumps(corpo), encoding="utf-8")
    if mtime is not None:
        os.utime(str(manifesto), (mtime, mtime))
    return pasta, manifesto


def test_detectar_duplicatas_acha_par_pre_existente_em_nfc_e_nfd(tmp_path):
    """As duas pastas NÃO passam por exportar() — são o estoque manual que já
    está no disco. `detectar_duplicatas` tem que achar o par pelo nome de
    exibição (NFC+casefold) mesmo sem terem vindo do write-side corrigido."""
    import unicodedata
    raiz = tmp_path / "lib"
    nfc = unicodedata.normalize("NFC", "Formatura Mônica")
    nfd = unicodedata.normalize("NFD", "Formatura Mônica")
    assert nfc != nfd                                 # bytes diferentes, leitura igual

    agora = time.time()
    _pasta_a, man_a = _pasta_biblioteca_manual(raiz, nfc, nfc, mtime=agora - 100)
    _pasta_b, man_b = _pasta_biblioteca_manual(raiz, nfd, nfd, mtime=agora)   # mais recente

    grupos = B.detectar_duplicatas(str(raiz))

    assert len(grupos) == 1, "não achou o par duplicado NFC/NFD"
    grupo = grupos[0]
    assert grupo["canonica"]["manifesto"] == str(man_b)          # a mais recente vence
    assert [d["manifesto"] for d in grupo["duplicatas"]] == [str(man_a)]


def test_detectar_duplicatas_ignora_acervos_genuinamente_diferentes(tmp_path):
    raiz = tmp_path / "lib"
    _pasta_biblioteca_manual(raiz, "Formatura Monica", "Formatura Monica")
    _pasta_biblioteca_manual(raiz, "Casamento Outro Evento", "Casamento Outro Evento",
                              dados={"originais": {"Z9": "F:/ev/Z9.MOV"}, "proxies": {},
                                     "resolucoes": {}, "lixo": [],
                                     "takes": [{"src": "Z9", "in": 0, "out": 1, "pilha": "ouro"}]})

    grupos = B.detectar_duplicatas(str(raiz))

    assert grupos == []


def test_detectar_duplicatas_nao_funde_por_src_curto_coincidente_sem_originais(tmp_path):
    """`src` é um código CURTO por cartão ("P1", "C0001") que se repete entre
    eventos genuinamente diferentes — câmeras diferentes, cartão formatado de
    novo. Sem `originais` resolvendo pro arquivo de verdade, a coincidência de
    texto NÃO pode fundir dois acervos sem relação nenhuma."""
    raiz = tmp_path / "lib"
    # BASE já usa src "P1" — os dois ficam com o MESMO src cru, mas SEM
    # `originais` (apagado de propósito) pra não ter como resolver o arquivo.
    sem_originais = {"originais": {}, "proxies": {}, "resolucoes": {}, "lixo": [],
                      "takes": [dict(TAKE)]}
    _pasta_biblioteca_manual(raiz, "Evento Um", "Evento Um", dados=sem_originais)
    _pasta_biblioteca_manual(raiz, "Evento Dois", "Evento Dois", dados=sem_originais)

    grupos = B.detectar_duplicatas(str(raiz))

    assert grupos == [], "acervos sem relação foram fundidos por coincidência de src cru"


def test_detectar_duplicatas_funde_nomes_diferentes_quando_a_midia_original_e_a_mesma(tmp_path):
    """O caso real que a assinatura de conteúdo deveria cobrir: nome de
    exibição diferente (o editor renomeou uma cópia, ou o nome veio do
    fallback de arquivo), mas o `src` resolve pro MESMO caminho original nos
    dois — é o mesmo material, tem que fundir."""
    raiz = tmp_path / "lib"
    dados_a = {"originais": {"P1": "F:/ev/P1.MOV"}, "proxies": {}, "resolucoes": {},
               "lixo": [], "takes": [{"src": "P1", "in": 0, "out": 2, "pilha": "ouro"}]}
    dados_b = {"originais": {"Q1": "F:/ev/P1.MOV"}, "proxies": {}, "resolucoes": {},
               "lixo": [], "takes": [{"src": "Q1", "in": 0, "out": 2, "pilha": "ouro"}]}
    _pasta_biblioteca_manual(raiz, "Nome Antigo", "Nome Antigo", dados=dados_a)
    _pasta_biblioteca_manual(raiz, "Nome Novo", "Nome Novo", dados=dados_b)

    grupos = B.detectar_duplicatas(str(raiz))

    assert len(grupos) == 1, "mesma mídia original com nomes diferentes não foi reconhecida"


def test_consolidar_duplicatas_preserva_a_outra_pasta_em_quarentena(tmp_path):
    """Padrão (`apagar=False`): NUNCA apaga. A duplicata sai do lugar
    original e vai pra `_duplicatas_consolidadas/`, íntegra."""
    import unicodedata
    raiz = tmp_path / "lib"
    nfc = unicodedata.normalize("NFC", "Formatura Mônica")
    nfd = unicodedata.normalize("NFD", "Formatura Mônica")

    agora = time.time()
    _pasta_biblioteca_manual(raiz, nfc, nfc, mtime=agora - 100)
    _pasta_b, man_b = _pasta_biblioteca_manual(raiz, nfd, nfd, mtime=agora)

    resumo = B.consolidar_duplicatas(str(raiz))

    assert man_b.exists(), "a canônica sumiu"
    quarentena = raiz / "_duplicatas_consolidadas"
    assert quarentena.exists(), "a duplicata não foi movida pra quarentena"
    achados = list(quarentena.rglob("ACERVO_*_manifest.json"))
    assert len(achados) == 1, "a pasta duplicada não sobreviveu (nem lá, nem no lugar original)"
    assert resumo["grupos"] == 1


def test_consolidar_duplicatas_apagar_true_remove_de_verdade(tmp_path):
    import unicodedata
    raiz = tmp_path / "lib"
    nfc = unicodedata.normalize("NFC", "Formatura Mônica")
    nfd = unicodedata.normalize("NFD", "Formatura Mônica")

    agora = time.time()
    pasta_a, _man_a = _pasta_biblioteca_manual(raiz, nfc, nfc, mtime=agora - 100)
    _pasta_b, man_b = _pasta_biblioteca_manual(raiz, nfd, nfd, mtime=agora)

    B.consolidar_duplicatas(str(raiz), apagar=True)

    assert man_b.exists()
    assert not pasta_a.exists(), "apagar=True devia remover a pasta duplicada de verdade"
    assert not (raiz / "_duplicatas_consolidadas").exists()


def test_pool_de_acervos_ignora_o_mesmo_manifesto_repetido(tmp_path):
    man = _pasta(tmp_path) / "DECUPADO_OURO_manifest.json"

    pool, _res, _seqs = D._pool_de_acervos([str(man), str(man)])

    assert len(pool) == 1, "o mesmo take entrou duas vezes no pool"


def test_dois_nomes_apontando_pro_mesmo_arquivo_nao_dobram_o_pool(tmp_path):
    """A ponta do caller: `resolver` ainda devolve os dois (dois NOMES foram
    pedidos), mas o pool deduplica pelo arquivo — o mesmo take não entra 2x."""
    pasta = _pasta(tmp_path)
    man = str(pasta / "DECUPADO_OURO_manifest.json")
    caminhos = ACV.resolver(["Decupagem", "FEIRA"],
                            {"Decupagem": man, "FEIRA": man}, str(pasta))
    assert len(caminhos) == 2                         # resolver não decide dedup

    pool, _res, _seqs = D._pool_de_acervos(caminhos)
    assert [t["src"] for t in pool] == ["P1"]         # mas o pool sim


# --------------------------------------------------------------------------
# ERRO FEIO (traceback de Python no painel do editor)
# --------------------------------------------------------------------------

@pytest.mark.parametrize("rotulo,conteudo", [
    ("lista no lugar de dict", "[1, 2, 3]"),
    ("string no lugar de dict", '"sou um manifesto"'),
    ("null", "null"),
])
def test_manifesto_com_tipo_errado_da_erro_legivel(tmp_path, rotulo, conteudo):
    pasta = _pasta(tmp_path, sprites=())
    (pasta / "DECUPADO_OURO_manifest.json").write_text(conteudo, encoding="utf-8")

    with pytest.raises((ValueError, B.ErroDeAcervo)):
        B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "X", str(tmp_path / "lib"))


def test_cli_com_manifesto_lista_sai_legivel_sem_traceback(tmp_path):
    """O sintoma que o editor via — pilha de Python no painel — não pode voltar.
    A CLI sai com erro (returncode 2) e uma frase em português, sem Traceback."""
    pasta = _pasta(tmp_path, sprites=())
    (pasta / "DECUPADO_OURO_manifest.json").write_text("[1,2]", encoding="utf-8")

    r = _cli(pasta, "X", tmp_path / "lib")

    assert r.returncode != 0
    assert "Traceback" not in (r.stderr or "")       # nunca mais pilha de Python
    assert "manifesto" in (r.stderr or "").lower()


def test_take_que_nao_e_dict_nao_pode_estourar_attributeerror(tmp_path):
    pasta = _pasta(tmp_path, dados=dict(BASE, takes=["sou uma string", None, dict(TAKE)]))

    with pytest.raises((ValueError, B.ErroDeAcervo)):
        B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "X", str(tmp_path / "lib"))


def test_destino_ocupado_por_arquivo_da_erro_legivel(tmp_path):
    raiz = tmp_path / "lib"
    raiz.mkdir()
    (raiz / "FEIRA").write_text("sou um arquivo, nao uma pasta", encoding="utf-8")

    with pytest.raises((ValueError, B.ErroDeAcervo)):
        B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json",
                   "FEIRA", str(raiz))


def test_sprite_que_e_diretorio_nao_pode_deixar_acervo_pela_metade(tmp_path):
    raiz = tmp_path / "lib"
    pasta = _pasta(tmp_path, dados=dict(
        BASE, takes=[dict(TAKE, sprite="sprites/takes/PASTA"),
                     dict(TAKE, src="P2", sprite="sprites/takes/P2_0.0.jpg")]),
        sprites=("P2_0.0.jpg",))
    (pasta / "sprites" / "takes" / "PASTA").mkdir()

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "D", str(raiz))

    assert "sprites/takes/PASTA" in r["sprites_faltando"]
    assert (raiz / "D" / "sprites" / "takes" / "P2_0.0.jpg").exists()   # o resto foi


def test_sprite_diretorio_grava_o_acervo_e_reporta_o_sprite_torto(tmp_path):
    """Antes: a exceção subia DEPOIS de o manifesto ter sido gravado, deixando o
    acervo pela metade. Agora o sprite-pasta é fail-soft — o acervo é publicado
    inteiro e o sprite torto entra em `sprites_faltando`, sem exceção."""
    raiz = tmp_path / "lib"
    pasta = _pasta(tmp_path, dados=dict(
        BASE, takes=[dict(TAKE, sprite="sprites/takes/PASTA")]), sprites=())
    (pasta / "sprites" / "takes" / "PASTA").mkdir()

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "D", str(raiz))

    assert (raiz / "D" / "ACERVO_d_manifest.json").exists()    # acervo inteiro
    assert "sprites/takes/PASTA" in r["sprites_faltando"]       # e o torto foi reportado


def test_tmp_nao_fica_para_tras_quando_a_troca_falha(tmp_path, monkeypatch):
    """Era xfail: `_escrever_json` não limpava o .tmp.<pid> quando o `os.replace`
    falhava (PermissionError por handle aberto é rotina no Windows), e sobrava
    lixo dentro da pasta do acervo — que a faxina de resíduos não conhece.

    Fechou junto com a publicação atômica do par manifesto+XML: `_publicar` apaga
    os dois temporários num `finally`, igual ao `acervos._escrever` já fazia. Os
    dois escritores da biblioteca passaram a se comportar igual."""
    raiz = tmp_path / "lib"
    pasta = _pasta(tmp_path)

    def _explode(a, b):
        raise PermissionError("handle aberto pelo Premiere")
    monkeypatch.setattr(B.os, "replace", _explode)

    with pytest.raises(PermissionError):
        B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    sobrou = [n for n in os.listdir(raiz / "FEIRA") if ".tmp." in n]
    assert sobrou == [], "resíduo .tmp deixado na biblioteca: %r" % sobrou


# --------------------------------------------------------------------------
# fps misto
# --------------------------------------------------------------------------

@pytest.mark.parametrize("fps", [[float("nan"), float("nan")],
                                 [float("nan"), 23.976],
                                 [float("inf"), 24]])
def test_fps_nao_finito_nao_pode_virar_alarme_falso(capsys, fps):
    assert D._avisar_fps_misto(fps) is False
    assert "nan" not in capsys.readouterr().out.lower()


def test_fps_zero_negativo_texto_e_none_sao_ignorados(capsys):
    """Blindagem: o que NÃO é cadência válida some sem derrubar a montagem."""
    assert D._avisar_fps_misto([0, -24, None, "abc", "", {}, []]) is False
    assert capsys.readouterr().out == ""


def test_fps_em_texto_ainda_conta_como_cadencia(capsys):
    """'23.976' vindo de manifesto escrito por outra ferramenta é aceito — o
    float() cobre. Documenta que a coerção é DELIBERADA, não acidente."""
    assert D._avisar_fps_misto(["23.976", 30]) is True
    assert "23,976" in capsys.readouterr().out       # e sai com vírgula, em pt-BR


def test_fps_iguais_com_precisao_diferente_nao_alarmam(capsys):
    assert D._avisar_fps_misto([29.97, 29.97002997003, "29.97"]) is False
    assert capsys.readouterr().out == ""


def test_cinco_acervos_com_cinco_cadencias_listam_todas(capsys):
    assert D._avisar_fps_misto([24, 25, 29.97, 50, 59.94]) is True
    saida = capsys.readouterr().out
    for esperado in ("24", "25", "29,97", "50", "59,94"):
        assert esperado in saida
    assert "AVISO" in saida


def test_sequencia_que_nao_e_dict_nao_derruba_o_pool(tmp_path):
    """Regressão do commit 36d847b: manifesto legado com `sequencia` string."""
    pasta = _pasta(tmp_path, dados=dict(BASE, sequencia="23.976 fps"))
    man = str(pasta / "DECUPADO_OURO_manifest.json")

    pool, _res, seqs = D._pool_de_acervos([man])

    assert len(pool) == 1
    assert seqs == ["23.976 fps"]                    # passa adiante, sem ler .fps


# --------------------------------------------------------------------------
# fundir: o que já está sólido e o que não está
# --------------------------------------------------------------------------

def test_colisao_de_src_nao_cria_nem_a_pasta_do_acervo(tmp_path):
    """Blindagem forte: quando `fundir` recusa, a biblioteca não pode ter sido
    tocada — nem a pasta de destino, nem o manifesto, nem um .tmp."""
    raiz = tmp_path / "lib"
    B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))
    alvo = raiz / "FEIRA" / "ACERVO_feira_manifest.json"
    antes_bytes = alvo.read_bytes()
    antes_arquivos = sorted(os.listdir(raiz / "FEIRA"))

    outro_cartao = _pasta(tmp_path, "cartao2", dados={
        "originais": {"P1": "G:/OUTRO_CARTAO/P1.MOV"}, "proxies": {}, "resolucoes": {},
        "lixo": [], "takes": [{"src": "P1", "in": 0, "out": 1, "pilha": "ouro"}]},
        sprites=())

    with pytest.raises(B.ErroDeAcervo):
        B.exportar(str(outro_cartao), "DECUPADO_OURO_manifest.json", "FEIRA",
                   str(raiz), modo="somar")

    assert alvo.read_bytes() == antes_bytes                       # byte a byte
    assert sorted(os.listdir(raiz / "FEIRA")) == antes_arquivos  # sem .tmp sobrando


def test_fundir_consigo_mesmo_e_idempotente():
    """Somar o acervo com ele mesmo não pode inventar take nem perder campo."""
    fundido, pulados = ACV.fundir(BASE, BASE)

    assert len(fundido["takes"]) == 1
    assert pulados == ["P1"]
    assert fundido["originais"] == BASE["originais"]


def test_fundir_barra_e_caixa_diferentes_sao_o_mesmo_arquivo():
    """`_norm_caminho`: F:\\ev\\P1.MOV e f:/EV/p1.mov são o MESMO original —
    tratá-los como colisão travaria uma soma legítima."""
    fundido, pulados = ACV.fundir(
        {"takes": [{"src": "P1"}], "originais": {"P1": r"F:\ev\P1.MOV"}},
        {"takes": [{"src": "P1"}], "originais": {"P1": "f:/EV/p1.mov"}})

    assert pulados == ["P1"]
    assert len(fundido["takes"]) == 1


def test_take_sem_entrada_em_originais_e_recusado_ou_completado():
    fundido, _pulados = ACV.fundir(
        {"takes": [{"src": "P1"}], "originais": {"P1": "F:/a/P1.MOV"}},
        {"takes": [{"src": "P9"}], "originais": {}})

    entrou = {t["src"] for t in fundido["takes"]}
    assert "P9" not in entrou or "P9" in fundido["originais"]


def test_fundir_com_manifesto_lista_recusa_sem_attributeerror():
    with pytest.raises((ACV.ErroDeAcervo, ValueError)):
        ACV.fundir([{"src": "P1"}], BASE)


def test_fundir_preserva_o_nome_de_exibicao_do_acervo():
    """O nome é do ACERVO, não da decupagem: a soma não pode renomeá-lo."""
    velho = dict(BASE, acervo_nome="FEIRA")
    fundido, _ = ACV.fundir(velho, dict(BASE, originais={"P9": "F:/ev/P9.MOV"},
                                        acervo_nome="Decupagem 2"))
    assert fundido["acervo_nome"] == "FEIRA"

    vazio, _ = ACV.fundir({"acervo_nome": "FEIRA"}, dict(BASE, acervo_nome="Outro"))
    assert vazio["acervo_nome"] == "FEIRA"        # acervo zerado também segura o nome


# --------------------------------------------------------------------------
# nome de pasta: o que JÁ está seguro (blindagem contra regressão)
# --------------------------------------------------------------------------

@pytest.mark.parametrize("reservado", ["CON", "aux", "NUL", "com1", "LPT9", "prn"])
def test_nome_reservado_do_windows_vira_pasta_criavel(tmp_path, reservado):
    r = B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json",
                   reservado, str(tmp_path / "lib"))

    assert os.path.isdir(r["destino"])


@pytest.mark.parametrize("reservado", ["CON", "aux", "com1", "LPT9", "CON.txt"])
def test_pasta_segura_neutraliza_o_nome_reservado(reservado):
    """Antes devolvia o próprio nome ('CON' -> 'con'), que o Windows reserva
    igual. Agora o nome-base da saída NÃO pode ser reservado — 'CON.txt' também,
    porque a reserva olha o pedaço antes do ponto."""
    saida = B.pasta_segura(reservado)
    assert saida.split(".")[0].strip().lower() not in B._RESERVADOS


@pytest.mark.parametrize("hostil", [
    r"..\..\..\Windows\System32", "../../etc/passwd", "..", "...",
    "C:/Windows", r"\\servidor\share", "acervo/../../fora", 'as"pas',
    "\x00nulo", "tab\tno\tmeio", "ponto.final.", "  espaco  ",
])
def test_nome_hostil_nunca_escapa_de_um_unico_nivel(tmp_path, hostil):
    """O contrato que mais importa: qualquer que seja o nome, o destino é UM
    filho direto da raiz. Hoje isso vale — `_PROIBIDOS` come '/', '\\' e ':',
    e o `strip(' .')` mata o '..'."""
    raiz = tmp_path / "lib"
    destino = B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json",
                         hostil, str(raiz))["destino"]

    assert os.path.dirname(os.path.abspath(destino)) == os.path.abspath(str(raiz))
    assert os.path.abspath(destino).startswith(os.path.abspath(str(raiz)) + os.sep)


def test_nome_gigante_nao_estoura_o_nome_de_pasta(tmp_path):
    """300 caracteres: a pasta corta em 80 e o manifesto em 60 — nada de
    NameTooLong no meio da exportação."""
    r = B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json",
                   "N" * 300, str(tmp_path / "lib"))

    assert len(os.path.basename(r["destino"])) == 80
    assert os.path.exists(r["manifesto"])
    assert json.loads(open(r["manifesto"], encoding="utf-8").read())["acervo_nome"] == "N" * 300


def test_nome_so_de_emoji_gera_pasta_valida_e_manifesto_com_slug(tmp_path):
    r = B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json",
                   "🎉🎊", str(tmp_path / "lib"))

    assert os.path.basename(r["destino"]) == "🎉🎊"          # legível pro editor
    assert r["manifesto"].endswith("ACERVO_acervo_manifest.json")   # slug sempre ASCII
    assert os.path.exists(r["destino"])


def test_slug_e_estavel_entre_nfc_e_nfd():
    """O manifesto NÃO se divide por causa de acento composto — só a pasta se
    divide (ver o xfail do NFC/NFD acima)."""
    import unicodedata
    assert ACV.slug(unicodedata.normalize("NFC", "Mônica")) == \
           ACV.slug(unicodedata.normalize("NFD", "Mônica")) == "monica"


# --------------------------------------------------------------------------
# ida e volta: exportar -> ler de volta
# --------------------------------------------------------------------------

def test_acervo_exportado_e_lido_de_volta_sem_perder_campo(tmp_path):
    """O manifesto que sai da biblioteca tem que alimentar `pool_movimento`
    com tudo — inclusive os sinais novos (cena_uid, foco, hora de gravação)."""
    rico = dict(TAKE, sujeito="noiva", tema="festa", framing="close", balde="B",
                grupo=3, local="salao", cena_uid="c1", foco=0.91, camera="A",
                score=0.77, peak_frac=0.4, timestamp_gravacao="2026-07-19T20:00:00",
                mov={"mag_media": 1.5}, direcao="esq")
    pasta = _pasta(tmp_path, dados=dict(BASE, takes=[rico],
                                        sequencia={"fps": 23.976, "w": 3840, "h": 2160}))

    saida = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA",
                       str(tmp_path / "lib"))
    man = json.loads(open(saida["manifesto"], encoding="utf-8").read())
    pool, _res = D.pool_movimento(man, pilhas=("ouro",))

    assert len(pool) == 1
    t = pool[0]
    assert t["orig"] == "F:/ev/P1.MOV"            # aponta pra mídia REAL, não pra lib
    assert (t["sujeito"], t["tema"], t["cena_uid"], t["foco"]) == ("noiva", "festa", "c1", 0.91)
    assert t["timestamp_gravacao"] == "2026-07-19T20:00:00"
    assert t["mag_media"] == 1.5 and t["tier"] == 0
    assert man["sequencia"]["fps"] == 23.976      # a cadência sobrevive pro fps misto


def test_acervo_exportado_nao_leva_a_midia_bruta(tmp_path):
    """O contrato do módulo: a biblioteca guarda CLASSIFICAÇÃO, nunca vídeo.
    Os caminhos continuam apontando pro disco de origem."""
    saida = B.exportar(str(_pasta(tmp_path)), "DECUPADO_OURO_manifest.json",
                       "FEIRA", str(tmp_path / "lib"))
    man = json.loads(open(saida["manifesto"], encoding="utf-8").read())

    assert man["originais"]["P1"] == "F:/ev/P1.MOV"
    for raiz_dir, _dirs, arqs in os.walk(saida["destino"]):
        for a in arqs:
            assert not a.lower().endswith((".mov", ".mp4", ".mxf")), \
                "mídia bruta entrou na biblioteca: " + os.path.join(raiz_dir, a)


def test_cli_resumo_sai_em_utf8_legivel(tmp_path):
    """Blindagem: acento e emoji no nome atravessam a CLI inteira (o painel
    passa PYTHONIOENCODING=utf-8 em ponte.js:369)."""
    raiz = tmp_path / "lib"
    r = _cli(_pasta(tmp_path), "Formatura Mônica 🎉", raiz)

    assert r.returncode == 0, r.stderr
    resumo = json.loads([l for l in r.stdout.splitlines()
                         if l.startswith("RESUMO ")][0][len("RESUMO "):])
    assert resumo["nome"] == "Formatura Mônica 🎉"
    assert os.path.isdir(os.path.join(str(raiz), "Formatura Mônica 🎉"))


# --------------------------------------------------------------------------
# _normalizar_decupagens e formatos
# --------------------------------------------------------------------------

def test_normalizar_decupagens_nao_estraga_campo_estruturado():
    """Regressão do commit 36d847b: dict/lista viravam str(dict) e o dado sumia."""
    dec = {"movimento": "DECUPADO_OURO_manifest.json",
           "fala": "C:/ja/absoluto/F_manifest.json",
           "acervos": {"FEIRA": "x_manifest.json"},
           "lista": ["a", "b"], "vazio": "", "nulo": None, "num": 7}
    D._normalizar_decupagens(dec, r"C:\proj")

    assert dec["movimento"] == os.path.normpath(r"C:\proj\DECUPADO_OURO_manifest.json")
    assert dec["fala"] == "C:/ja/absoluto/F_manifest.json"      # absoluto fica
    assert dec["acervos"] == {"FEIRA": "x_manifest.json"}     # intacto
    assert dec["lista"] == ["a", "b"] and dec["vazio"] == ""
    assert dec["nulo"] is None and dec["num"] == 7


@pytest.mark.parametrize("torto", [None, [], "texto", 42])
def test_normalizar_decupagens_aguenta_tipo_errado(torto):
    assert D._normalizar_decupagens(torto, r"C:\proj") is None


def test_formatos_cache_envelhece_quando_a_midia_chega_depois(tmp_path):
    """`_indice` cacheia a pasta pra sempre (só `limpar_cache` zera). Numa pasta
    varrida ANTES de a mídia aparecer, todo original vira '.MOV' chutado até o
    processo morrer. Segura o pressuposto 'consumidor é CLI curto' do módulo."""
    FMT.limpar_cache()
    pasta = tmp_path / "midia"
    pasta.mkdir()

    assert FMT.nome_original(str(pasta), "C0001") == "C0001.MOV"   # nada no disco
    (pasta / "C0001.MP4").write_bytes(b"video")
    assert FMT.nome_original(str(pasta), "C0001") == "C0001.MOV"   # cache velho manda

    FMT.limpar_cache()
    assert FMT.nome_original(str(pasta), "C0001") == "C0001.MP4"   # agora acha


def test_formatos_prefere_o_original_ao_proxy_e_preserva_a_caixa(tmp_path):
    FMT.limpar_cache()
    pasta = tmp_path / "midia"
    pasta.mkdir()
    (pasta / "C0001.MP4").write_bytes(b"v")
    (pasta / "C0001.MoV").write_bytes(b"v")

    assert FMT.nome_original(str(pasta), "C0001") == "C0001.MoV"   # .mov ganha; caixa real
    FMT.limpar_cache()
