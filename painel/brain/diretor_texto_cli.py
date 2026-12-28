"""Borda de processo do Diretor por texto usada pelo painel CEP."""
import argparse
import json
import os
import sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)

from brain.editar import diretor
from brain.editar import diretor_texto


def executar(payload, chamar_llm=diretor._chamar_llm):
    if not isinstance(payload, dict):
        return {"grupo": "nao_consigo_ainda", "codigo": "pedido_invalido"}
    return diretor_texto.interpretar_pedido(
        payload.get("pedido"), payload.get("selecionados"), chamar_llm)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("entrada")
    args = parser.parse_args()
    try:
        with open(args.entrada, encoding="utf-8") as arquivo:
            payload = json.load(arquivo)
        resultado = executar(payload)
    except Exception:
        resultado = {"grupo": "nao_consigo_ainda", "codigo": "entrada_invalida"}
    print(json.dumps(resultado, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
