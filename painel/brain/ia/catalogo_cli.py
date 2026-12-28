# -*- coding: utf-8 -*-
"""CLI do catálogo de modelos.

Uso:
    py -3.12 brain/ia/catalogo_cli.py [listar] [--papel grosso|forte|juiz]
                                      [--ordem inteligencia|custo|ipd]
    py -3.12 brain/ia/catalogo_cli.py atualizar [--saida <PROJECT>/ia/catalogo_modelos.json]
    py -3.12 brain/ia/catalogo_cli.py --atualizar [--papel ...]

Saída: linhas legíveis e, na ÚLTIMA linha, `RESUMO {json}` (código 0 sempre
que o catálogo pôde ser lido — sem rede, volta para a semente e diz
`offline: true`).
"""
import argparse
import json
import os
import sys

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)

from brain.ia import catalogo as CAT   # noqa: E402


def _linha(item):
    indice = item.get("indice_inteligencia")
    rac = item.get("raciocinio") or {}
    return "%-38s in %-8s out %-8s idx %-5s ctx %-8s%s" % (
        item.get("id"), item.get("preco_in"), item.get("preco_out"),
        "-" if indice is None else indice, item.get("contexto"),
        "  (raciocínio obrigatório)" if rac.get("obrigatorio") else "")


def main(argv=None):
    ap = argparse.ArgumentParser(description="Catálogo de modelos de IA do DECUPA")
    ap.add_argument("comando", nargs="?", default="listar",
                    choices=["listar", "atualizar"])
    ap.add_argument("--atualizar", action="store_true",
                    help="baixa o catálogo vivo da OpenRouter antes de listar")
    ap.add_argument("--papel", choices=list(CAT.PAPEIS))
    ap.add_argument("--ordem", default="inteligencia",
                    choices=["inteligencia", "custo", "ipd"])
    ap.add_argument("--saida", help="grava também o catálogo neste arquivo")
    ap.add_argument("--todos", action="store_true",
                    help="lista também os sem saída estruturada")
    ap.add_argument("--timeout", type=float, default=30)
    args = ap.parse_args(argv)

    if args.comando == "atualizar" or args.atualizar:
        catalogo = CAT.atualizar(saida=args.saida, timeout=args.timeout)
    else:
        catalogo = CAT.carregar()
        if args.saida:
            try:
                CAT.gravar_atomico(args.saida, catalogo)
            except Exception as exc:
                catalogo.setdefault("avisos", []).append(
                    "não consegui gravar %s (%s)" % (args.saida, type(exc).__name__))

    lista = CAT.filtrar(catalogo, papel=args.papel, so_estruturado=not args.todos,
                        ordem=args.ordem)
    for item in lista:
        print(_linha(item), flush=True)
    for aviso in catalogo.get("avisos") or []:
        print("AVISO " + aviso, flush=True)
    resumo = {
        "estado": "offline" if catalogo.get("offline") else "ok",
        "offline": bool(catalogo.get("offline")),
        "erro": catalogo.get("erro"),
        "atualizadoEm": catalogo.get("atualizadoEm"),
        "total": len(catalogo.get("modelos") or []),
        "papel": args.papel,
        "recomendados": catalogo.get("recomendados") or {},
        "modelos": [m.get("id") for m in lista],
        "saida": args.saida,
    }
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
