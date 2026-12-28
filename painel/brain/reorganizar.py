"""Reorganiza uma decupagem JA FEITA sem redecupar: le o *_manifest.json e re-emite
o XML com outra ordenacao — o botao "Reorganizar" do plugin.

  --ordem cronologica  clips por (fonte, in) em cada track (default)
  --ordem tema         blocos por grupo de cena (cronologico dentro do grupo)

Uso: py -3.12 brain/reorganizar.py --manifest C:\\...\\DECUPADO_OURO_manifest.json
     --saida C:\\...\\DECUPADO_OURO_TEMA.xml --ordem tema
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from brain import decupar_ouro as D
from brain import xml_acervo as _XA

# `montar_pilhas` (manifesto -> pilhas) mudou de casa pro modulo PURO
# `brain/xml_acervo.py`, junto do `gerar_xml`: a biblioteca de acervos regera o
# XML a partir do manifesto na hora de exportar e nao pode arrastar numpy +
# brain.of + brain.visao (que e' o que importar `reorganizar` traria, via
# `decupar_ouro`). O nome continua AQUI porque e' onde `reclassificar` e a suite
# ja chamam — mesmo padrao da extracao do gerador.
_orig_path = _XA._orig_path
montar_pilhas = _XA.montar_pilhas


def main_args(manifest_path, saida, ordem="cronologica"):
    """Corpo do botao "Reorganizar", sem argparse (o CLI e os testes chamam aqui).
    O nome da SEQUENCIA sai do MANIFESTO (D.seq_nome_de) — nome fixo poria duas
    timelines homonimas no projeto quando o editor reorganiza dois acervos, e o
    painel acha a sequencia por padrao de nome."""
    man = json.load(open(manifest_path, encoding="utf-8"))
    D.SEQ.update(man.get("sequencia") or {})
    pilhas, cronologico = montar_pilhas(man, ordem)
    xml = D.gerar_xml(pilhas, man.get("resolucoes") or {},
                      seq_nome=D.seq_nome_de(manifest_path, "_" + ordem.upper()),
                      ordenar_cronologico=cronologico,
                      seq=man.get("sequencia") or None,
                      orientacoes=man.get("orientacoes") or None)
    with open(saida, "w", encoding="utf-8") as f:
        f.write(xml)
    return sum(len(v) for v in pilhas.values())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--saida", required=True)
    ap.add_argument("--ordem", choices=("cronologica", "tema"), default="cronologica")
    args = ap.parse_args()

    n = main_args(args.manifest, args.saida, args.ordem)
    print(f"ok ({args.ordem}, {n} clips): {args.saida}")


if __name__ == "__main__":
    main()
