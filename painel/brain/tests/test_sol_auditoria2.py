# -*- coding: utf-8 -*-
"""Provas executaveis da segunda auditoria SOL (20/jul/2026).

Somente cenarios isolados em ``tmp_path``.  Os marcadores xfail descrevem o
contrato correto sem mudar o baseline verde do produto enquanto os defeitos
continuam abertos.
"""
import json
import subprocess
import sys
import textwrap

import pytest

from brain import biblioteca as B
from brain.editar import diretor as D


def _origem(tmp_path, nome, src, com_xml=True):
    pasta = tmp_path / nome
    pasta.mkdir()
    manifesto = pasta / "DECUPADO_OURO_manifest.json"
    manifesto.write_text(json.dumps({
        "originais": {src: "F:/evento/%s.MOV" % src},
        "proxies": {}, "resolucoes": {}, "lixo": [],
        "takes": [{"src": src, "in": 0, "out": 1, "pilha": "ouro"}],
    }), encoding="utf-8")
    if com_xml:
        (pasta / "DECUPADO_OURO.xml").write_text(
            "<xmeml><name>%s</name></xmeml>" % src, encoding="utf-8")
    return pasta


def test_caminho_repetido_no_pool_e_deduplicado_antes_da_montagem(tmp_path):
    """Dupla rede contra o mesmo manifesto referenciado 2x. Desde 20/jul o
    `_pool_de_acervos` ja deduplica o ARQUIVO na entrada (o take entra 1x); o
    `montar_elenco` continua deduplicando por identidade de take la' na frente —
    as duas redes valem, e nenhuma sozinha pode deixar o mesmo clipe entrar 2x."""
    origem = _origem(tmp_path, "origem", "P1", com_xml=False)
    manifesto = origem / "DECUPADO_OURO_manifest.json"

    pool, _res, _seqs = D._pool_de_acervos([str(manifesto), str(manifesto)])
    assert len(pool) == 1
    elenco = D.montar_elenco(pool, 60, {"cortes_por_min": 41, "gap_cena": 2})
    assert len(elenco) == 1


def test_refazer_de_origem_sem_xml_gera_o_XML_NOVO_em_vez_de_deixar_o_velho(tmp_path):
    """CONTRATO REESCRITO (20/jul). O defeito coberto continua o mesmo — "uma
    importacao futura traz a timeline VELHA como se fosse a nova" —, mas a
    afirmacao certa mudou.

    A versao anterior deste teste cobrava que o XML antigo fosse REMOVIDO e que o
    resumo dissesse `xml == ""`. Isso fazia sentido enquanto o XML era COPIADO da
    origem: sem XML na origem, nao havia o que copiar, e a unica saida honesta era
    apagar o que estava la'.

    Com a regeracao o XML deixa de depender da origem: ele e' derivado do
    MANIFESTO, que sempre existe. Nao ha' mais "origem sem XML" — ha' um XML novo
    e correto, que e' MELHOR que nenhum. Remover obrigaria o editor a reorganizar
    o acervo a mao so' pra conseguir importar."""
    raiz = tmp_path / "biblioteca"
    antiga = _origem(tmp_path, "antiga", "ANTIGO", com_xml=True)
    nova = _origem(tmp_path, "nova", "NOVO", com_xml=False)

    B.exportar(str(antiga), "DECUPADO_OURO_manifest.json", "EVENTO", str(raiz))
    resultado = B.exportar(str(nova), "DECUPADO_OURO_manifest.json", "EVENTO",
                           str(raiz), modo="refazer")

    destino = raiz / "EVENTO"
    manifesto = json.loads((destino / "ACERVO_evento_manifest.json").read_text(
        encoding="utf-8"))
    assert [t["src"] for t in manifesto["takes"]] == ["NOVO"]

    alvo_xml = destino / "ACERVO_evento.xml"
    assert resultado["xml"] == str(alvo_xml)
    xml = alvo_xml.read_text(encoding="utf-8")
    assert "NOVO" in xml
    assert "ANTIGO" not in xml, "o XML da versao ANTERIOR continua importavel"


def test_falha_ao_trocar_o_XML_preserva_a_versao_anterior_inteira(tmp_path, monkeypatch):
    """CONTRATO REESCRITO (20/jul): o defeito e' o mesmo (manifesto novo + XML
    velho), mas a injecao de falha mudou de lugar. Nao existe mais copia do XML —
    ele e' gerado e PUBLICADO. O que pode falhar no Windows e' a troca do arquivo
    quando o Premiere esta' segurando o XML aberto.

    Invariante: manifesto e XML viram JUNTOS, ou nenhum dos dois."""
    raiz = tmp_path / "biblioteca"
    antiga = _origem(tmp_path, "antiga", "ANTIGO", com_xml=True)
    nova = _origem(tmp_path, "nova", "NOVO", com_xml=True)
    B.exportar(str(antiga), "DECUPADO_OURO_manifest.json", "EVENTO", str(raiz))

    destino = raiz / "EVENTO"
    alvo_manifesto = destino / "ACERVO_evento_manifest.json"
    alvo_xml = destino / "ACERVO_evento.xml"
    antes_manifesto = alvo_manifesto.read_bytes()
    antes_xml = alvo_xml.read_bytes()
    troca_real = B.os.replace

    def falhar_so_no_xml(origem, alvo):
        if str(alvo).lower().endswith(".xml"):
            raise PermissionError("XML aberto pelo Premiere")
        return troca_real(origem, alvo)

    monkeypatch.setattr(B.os, "replace", falhar_so_no_xml)
    with pytest.raises(PermissionError):
        B.exportar(str(nova), "DECUPADO_OURO_manifest.json", "EVENTO",
                   str(raiz), modo="refazer")

    assert alvo_manifesto.read_bytes() == antes_manifesto
    assert alvo_xml.read_bytes() == antes_xml


def test_falha_ao_trocar_o_MANIFESTO_devolve_o_XML_anterior(tmp_path, monkeypatch):
    """O outro lado do par: se o XML ja' foi publicado e a troca do manifesto
    falha, o acervo ficaria com timeline NOVA e manifesto VELHO — a mesma mentira
    ao contrario. O XML anterior volta."""
    raiz = tmp_path / "biblioteca"
    antiga = _origem(tmp_path, "antiga", "ANTIGO", com_xml=True)
    nova = _origem(tmp_path, "nova", "NOVO", com_xml=True)
    B.exportar(str(antiga), "DECUPADO_OURO_manifest.json", "EVENTO", str(raiz))

    destino = raiz / "EVENTO"
    alvo_manifesto = destino / "ACERVO_evento_manifest.json"
    alvo_xml = destino / "ACERVO_evento.xml"
    antes_manifesto = alvo_manifesto.read_bytes()
    antes_xml = alvo_xml.read_bytes()
    troca_real = B.os.replace

    def falhar_so_no_manifesto(origem, alvo):
        if str(alvo).lower().endswith(".json"):
            raise PermissionError("manifesto travado")
        return troca_real(origem, alvo)

    monkeypatch.setattr(B.os, "replace", falhar_so_no_manifesto)
    with pytest.raises(PermissionError):
        B.exportar(str(nova), "DECUPADO_OURO_manifest.json", "EVENTO",
                   str(raiz), modo="refazer")

    assert alvo_manifesto.read_bytes() == antes_manifesto
    assert alvo_xml.read_bytes() == antes_xml


def test_falha_no_PRIMEIRO_acervo_nao_deixa_meio_acervo_no_disco(tmp_path, monkeypatch):
    """Acervo NOVO (nao ha' versao anterior pra restaurar): se a troca do
    manifesto falha depois do XML publicado, "nenhum dos dois" quer dizer que o
    XML orfao tem que sumir — senao a biblioteca lista um acervo que nao existe."""
    raiz = tmp_path / "biblioteca"
    nova = _origem(tmp_path, "nova", "NOVO", com_xml=True)
    troca_real = B.os.replace

    def falhar_so_no_manifesto(origem, alvo):
        if str(alvo).lower().endswith(".json"):
            raise PermissionError("manifesto travado")
        return troca_real(origem, alvo)

    monkeypatch.setattr(B.os, "replace", falhar_so_no_manifesto)
    with pytest.raises(PermissionError):
        B.exportar(str(nova), "DECUPADO_OURO_manifest.json", "EVENTO", str(raiz))

    destino = raiz / "EVENTO"
    assert not (destino / "ACERVO_evento.xml").exists()
    assert not (destino / "ACERVO_evento_manifest.json").exists()


def test_somar_nao_pode_criar_manifesto_completo_com_xml_so_da_ultima_parte(tmp_path):
    """Era xfail: somar fundia os manifestos mas copiava o XML da ULTIMA
    decupagem, entao os takes da primeira parte ficavam no manifesto e sumiam da
    importacao. Regerar do manifesto FUNDIDO fecha o defeito — o XML passa a ser
    sempre a projecao do que ficou na biblioteca."""
    raiz = tmp_path / "biblioteca"
    primeira = _origem(tmp_path, "primeira", "PARTE_A", com_xml=True)
    segunda = _origem(tmp_path, "segunda", "PARTE_B", com_xml=True)

    B.exportar(str(primeira), "DECUPADO_OURO_manifest.json", "EVENTO", str(raiz))
    B.exportar(str(segunda), "DECUPADO_OURO_manifest.json", "EVENTO",
               str(raiz), modo="somar")

    destino = raiz / "EVENTO"
    manifesto = json.loads((destino / "ACERVO_evento_manifest.json").read_text(
        encoding="utf-8"))
    xml = (destino / "ACERVO_evento.xml").read_text(encoding="utf-8")
    assert [t["src"] for t in manifesto["takes"]] == ["PARTE_A", "PARTE_B"]
    assert "PARTE_A" in xml and "PARTE_B" in xml, \
        "manifesto tem as duas partes, mas o XML importavel so tem a ultima"


def test_dois_escritores_concorrentes_nao_podem_perder_um_acervo(tmp_path):
    projeto = tmp_path / "projeto"
    projeto.mkdir()
    memoria = projeto / "vibe_projeto.json"
    memoria.write_text('{"versao":1,"briefing":{"evento":"casamento"}}',
                       encoding="utf-8")

    codigo = textwrap.dedent(r"""
        import pathlib, sys, time
        from brain import acervos as A

        pasta, nome, manifesto, meu, outro = sys.argv[1:]
        ler_real = A._ler_mem

        def ler_sincronizado(p):
            resultado = ler_real(p)
            pathlib.Path(meu).write_text("pronto", encoding="utf-8")
            limite = time.time() + 10
            while not pathlib.Path(outro).exists():
                if time.time() > limite:
                    raise RuntimeError("o outro escritor nao chegou")
                time.sleep(0.01)
            return resultado

        A._ler_mem = ler_sincronizado
        A.registrar(pasta, nome, manifesto)
    """)
    pronto_a = tmp_path / "a.pronto"
    pronto_b = tmp_path / "b.pronto"
    cmd_a = [sys.executable, "-c", codigo, str(projeto), "ACERVO A",
             "F:/biblioteca/A.json", str(pronto_a), str(pronto_b)]
    cmd_b = [sys.executable, "-c", codigo, str(projeto), "ACERVO B",
             "F:/biblioteca/B.json", str(pronto_b), str(pronto_a)]

    a = subprocess.Popen(cmd_a, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True)
    b = subprocess.Popen(cmd_b, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True)
    saida_a, erro_a = a.communicate(timeout=20)
    saida_b, erro_b = b.communicate(timeout=20)
    assert a.returncode == 0, saida_a + erro_a
    assert b.returncode == 0, saida_b + erro_b

    final = json.loads(memoria.read_text(encoding="utf-8"))
    assert final["briefing"]["evento"] == "casamento"
    assert final["acervos"] == {
        "ACERVO A": "F:/biblioteca/A.json",
        "ACERVO B": "F:/biblioteca/B.json",
    }
