# -*- coding: utf-8 -*-
"""Servidor de mentira no lugar da OpenRouter — para teste e para aceite vivo.

Fala o mesmo dialeto do endpoint de chat (mesmo formato de resposta, com
`usage.cost`), mas nunca sai da máquina: escuta em 127.0.0.1. Serve para provar
de ponta a ponta o reparo de formato do resumo — a primeira resposta vem torta
de propósito, a segunda vem no formato combinado.

Como usar no aceite vivo (com o painel ou com o CLI de verdade):

    py -3.12 -m brain.tests.apoio.openrouter_falso --porta 8765 --lixo-primeiro

e, no processo que vai falar com ele:

    DECUPA_OPENROUTER_URL=http://127.0.0.1:8765/api/v1/chat/completions
    OPENROUTER_API_KEY=chave-de-mentira
"""
import argparse
import http.server
import json
import threading

# Resposta TORTA: conversa em volta, sem JSON nenhum — é o tropeço real que o
# reparo existe para consertar.
RESPOSTA_TORTA = (
    "Claro! Aqui vai o resumo do evento, bem resumidinho:\n"
    "A festa começou tranquila e foi esquentando ao longo da noite.\n"
    "Qualquer coisa é só pedir que eu detalho mais.")


def resumo_valido():
    """A resposta no formato combinado, citando o primeiro take do dossiê."""
    return json.dumps({
        "visao_geral": ("Parece uma festa em salão fechado, com convidados "
                        "chegando aos poucos.\n\nO clima é de confraternização."),
        "blocos": [{"titulo": "Chegada dos convidados", "quando": "18:40–19:15",
                    "itens": [{"texto": "Convidados chegando na entrada",
                               "refs": ["T1"]}]}],
        "momentos_fortes": [{"texto": "A entrada do grupo em peso",
                             "refs": ["T1"]}],
    }, ensure_ascii=False)


class _Manipulador(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    lixo_primeiro = True
    pedidos = []            # o corpo de cada chamada recebida, na ordem

    def log_message(self, *_args):
        return              # silêncio: o log do teste é o do pytest

    def do_POST(self):
        tamanho = int(self.headers.get("Content-Length") or 0)
        corpo = self.rfile.read(tamanho).decode("utf-8", "replace")
        type(self).pedidos.append(corpo)
        primeira = len(type(self).pedidos) == 1
        texto = (RESPOSTA_TORTA if (primeira and type(self).lixo_primeiro)
                 else resumo_valido())
        carga = json.dumps({
            "choices": [{"message": {"content": texto}}],
            "usage": {"cost": 0.0012},
        }, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(carga)))
        self.end_headers()
        self.wfile.write(carga)


def subir(porta=0, lixo_primeiro=True):
    """Sobe o servidor numa thread. -> (servidor, url do endpoint).

    Porta 0 = o sistema escolhe uma livre (é o que os testes usam). O histórico
    das chamadas fica em `servidor.RequestHandlerClass.pedidos`."""
    classe = type("_ManipuladorDaVez", (_Manipulador,),
                  {"lixo_primeiro": bool(lixo_primeiro), "pedidos": []})
    servidor = http.server.HTTPServer(("127.0.0.1", int(porta)), classe)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    endereco, porta_real = servidor.server_address
    return servidor, "http://%s:%d/api/v1/chat/completions" % (endereco, porta_real)


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="OpenRouter de mentira em 127.0.0.1 (teste e aceite vivo).")
    ap.add_argument("--porta", type=int, default=8765)
    ap.add_argument("--lixo-primeiro", action="store_true",
                    help="a primeira resposta vem fora do formato (para ver o reparo)")
    args = ap.parse_args(argv)
    servidor, url = subir(args.porta, args.lixo_primeiro)
    print("de pé em %s" % url, flush=True)
    print("DECUPA_OPENROUTER_URL=%s" % url, flush=True)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        pass
    finally:
        servidor.shutdown()
        servidor.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
