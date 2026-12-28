# -*- coding: utf-8 -*-
"""Speed Ramp: o XML temporario sai de um clone podado, nunca da sequencia ativa.

Vivido 02/09: `livreRampPreparar` exportava a sequencia INTEIRA em FCP XML so
para tirar dela um clipe. O Premiere gera "Resultados da conversao de FCP.txt"
com os efeitos dos OUTROS clipes (Estabilizador, Dehancer, Transformar, volume
de audio) e abre o dialogo "Relatorios de traducao" a cada rodada — e a ponte
desiste em 20 s se o OK demora. Exportar um clone com so os clipes
selecionados saiu sem relatorio e sem dialogo (medido ao vivo, 4,8 s).
"""
import io
import os
import re

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _livre():
    return io.open(os.path.join(RAIZ, "jsx", "livre.jsx"), encoding="utf-8").read()


def _corpo(fonte, nome):
    m = re.search(r"\nfunction " + nome + r"\([^)]*\) \{([\s\S]*?)\n\}", fonte)
    assert m, nome + " nao encontrada"
    return re.sub(r"//[^\n]*", "", m.group(1))


def test_preparar_exporta_um_clone_podado_e_nao_a_sequencia_ativa():
    corpo = _corpo(_livre(), "livreRampPreparar")
    assert "_lvRampExportarSoSelecao(" in corpo, \
        "livreRampPreparar tem que exportar pelo clone podado"
    assert "seq.exportAsFinalCutProXML" not in corpo, \
        "exportar a sequencia ativa inteira e o que gera o relatorio/dialogo"


def test_clone_podado_preserva_a_original_e_some_no_fim():
    fonte = _livre()
    corpo = _corpo(fonte, "_lvRampExportarSoSelecao")
    assert ".clone()" in corpo, "o clone vem de Sequence.clone() (efeitos intactos)"
    assert ".remove(false, false)" in corpo, "poda por trackItem.remove sem ripple"
    assert "deleteSequence(" in corpo and ".close()" in corpo, "o clone e apagado no fim"
    assert "openSequence(" in corpo, "a sequencia original volta a ser a ativa"
    assert "exportAsFinalCutProXML" in corpo


def test_preparar_devolve_o_id_da_sequencia_original():
    # o helper UXP clona a rampa de volta para prep.sequenceID: tem que ser a
    # original, nunca o clone (que ja morreu quando o UXP roda)
    corpo = _corpo(_livre(), "livreRampPreparar")
    assert re.search(r"sequenceID:\s*origId", corpo), \
        "sequenceID do retorno precisa ser o da sequencia original (origId)"
