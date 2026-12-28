# -*- coding: utf-8 -*-
"""Contrato do painel pros acervos nomeados. O painel é ES5 estrito e roda dentro
do CEP, então aqui a gente trava a FIAÇÃO (que derivação é feita), não o visual."""
import os
import re
import subprocess

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
V4 = os.path.join(RAIZ, "extension-vibe", "js", "v4")


def _ler(nome):
    return open(os.path.join(V4, nome), encoding="utf-8").read()


def test_reimportacao_deriva_o_xml_do_ponteiro_e_nao_do_literal():
    src = _ler("fluxo.js")
    assert 'replace(/_manifest\\.json$/i, ".xml")' in src


def test_nome_de_sequencia_vem_do_helper():
    src = _ler("fluxo.js")
    assert "function baseDecupagem" in src
    assert "seqNomeReal || baseDecupagem(tipo)" in src


def test_reclass_xml_nao_e_mais_nome_fixo():
    """RISCO DESTRUTIVO: nome fixo sobrescreveria o XML de outro acervo."""
    src = _ler("takes.js")
    assert "function baseMovimento" in src
    assert 'baseMovimento() + "_RECLASS.xml"' in src
    assert '"DECUPADO_OURO_RECLASS.xml"' not in src


def test_adocao_varre_manifestos_de_acervo_alem_do_legado():
    src = _ler("ponte.js")
    assert "function manifestosDeMovimento" in src
    assert "ACERVO_" in src


def test_adocao_e_copia_usam_o_varredor_e_nao_o_literal():
    src = _ler("ponte.js")
    assert src.count("manifestosDeMovimento(") >= 4


def test_painel_continua_es5_estrito():
    for arq in ("fluxo.js", "ponte.js", "takes.js"):
        caminho = os.path.join(V4, arq)
        r = subprocess.run(["node", "--check", caminho], capture_output=True, text=True)
        assert r.returncode == 0, arq + ": " + r.stderr
        assert not re.search(r"=>", _ler(arq)), arq + " tem arrow function (ES5 quebra no CEP)"


def test_decupar_manda_o_nome_do_acervo_pro_pipeline():
    src = _ler("fluxo.js")
    assert '"--acervo", acervoNome' in src
    assert '"--acervo-modo", acervoModo' in src


def test_modal_de_nome_repetido_oferece_somar_e_refazer():
    """O modal MUDOU DE CASA (20/jul, item 1.1): era privado do fluxo.js, e por
    isso guardar na biblioteca pela aba Takes ou pelos Ajustes não perguntava
    nada — mandava "refazer" fixo e substituía o acervo. Agora é
    ui.perguntarAcervoExistente, um só pras três telas, com a terceira opção que
    o editor pediu ("outro nome").

    O invariante deste teste continua o mesmo: o fluxo de decupagem PERGUNTA
    quando o nome se repete, em vez de assumir."""
    fluxo = _ler("fluxo.js")
    assert "ui.perguntarAcervoExistente(" in fluxo, \
        "o fluxo parou de perguntar no nome repetido"
    assert 'acervoModo === "outro"' in fluxo, "o fluxo ignora a opção de outro nome"
    assert "function perguntarAcervoExistente" not in fluxo, \
        "voltou a existir um modal privado do fluxo — divergir entre cópias é o defeito"

    ui = _ler("ui.js")
    for escolha in ('res("somar")', 'res("refazer")', 'res("outro")'):
        assert escolha in ui, "o modal compartilhado não resolve com " + escolha


def test_helpers_de_acervo_leem_o_mapa_da_raiz():
    """O mapa mora em mem.acervos, NUNCA dentro de decupagens."""
    src = _ler("fluxo.js")
    assert "function acervosDoProjeto" in src
    assert "function acervoSugerido" in src
    assert "decupagens.acervos" not in src


def test_adocao_recupera_o_nome_de_exibicao_de_dentro_do_manifesto():
    """O mapa é {nome de exibição: arquivo} (brain/acervos.py:81), e o nome de
    exibição está gravado dentro do manifesto (decupar_pipeline.py:908).
    Chavear pelo slug racharia o acervo: decupar de novo em "Formatura Mônica"
    não acharia a chave "formatura-monica", o arquivo já estaria em uso, e o
    pipeline abriria um ACERVO_..._02 paralelo com os takes do MESMO evento."""
    src = _ler("ponte.js")
    assert "function nomeDeExibicaoAcervo" in src
    assert "acervo_nome" in src
    # o slug continua existindo, mas só como queda pra manifesto legado
    assert "function nomeDeArquivoAcervo" in src
