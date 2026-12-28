# -*- coding: utf-8 -*-
"""Opera o painel DECUPA.VIDEO aberto no Premiere, pela porta local de depuração.

Só usa a biblioteca padrão do Python. Uso: python painel.py ler | ir ABA | botoes |
clicar "TEXTO" | ferramenta ID | foto ARQUIVO.png   (--porta N, padrão 8088)
"""
import argparse
import base64
import json
import os
import socket
import struct
import sys
import time
import urllib.request

TELA = "document.getElementById('vibe-root')"


class Painel:
    def __init__(self, porta):
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/json" % porta, timeout=5) as r:
                alvos = [a for a in json.load(r) if a.get("type") == "page"]
        except OSError:
            alvos = []
        if not alvos:
            sys.exit("Não achei o painel. Abra o Premiere e Janela > Extensões > DECUPA.VIDEO.")
        caminho = alvos[0]["webSocketDebuggerUrl"].split("/", 3)[3]
        self.s = socket.create_connection(("127.0.0.1", porta), timeout=60)
        chave = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(("GET /%s HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (caminho, porta, chave)).encode())
        cab = b""
        while b"\r\n\r\n" not in cab:
            cab += self.s.recv(1)
        if b" 101 " not in cab.split(b"\r\n")[0]:
            sys.exit("O painel recusou a conexão local. Feche e abra o painel e tente de novo.")
        self.n = 0

    def _ler(self, tam):
        dados = b""
        while len(dados) < tam:
            parte = self.s.recv(tam - len(dados))
            if not parte:
                sys.exit("O painel fechou no meio do comando.")
            dados += parte
        return dados

    def _receber(self):
        texto = b""
        while True:
            b0, b1 = self._ler(2)
            tam = b1 & 127
            if tam == 126:
                tam = struct.unpack(">H", self._ler(2))[0]
            elif tam == 127:
                tam = struct.unpack(">Q", self._ler(8))[0]
            dados = self._ler(tam)
            if (b0 & 15) in (0, 1):
                texto += dados
                if b0 & 128:
                    return json.loads(texto.decode("utf-8"))

    def pedir(self, metodo, **params):
        self.n += 1
        d = json.dumps({"id": self.n, "method": metodo, "params": params}).encode()
        t = len(d)
        cab = b"\x81" + (bytes([128 | t]) if t < 126 else b"\xfe" + struct.pack(">H", t) if t < 65536
                         else b"\xff" + struct.pack(">Q", t))
        m = os.urandom(4)
        self.s.sendall(cab + m + bytes(c ^ m[i % 4] for i, c in enumerate(d)))
        while True:
            r = self._receber()
            if r.get("id") == self.n:
                return r.get("result") or {}

    def js(self, expr):
        r = self.pedir("Runtime.evaluate", expression=expr, awaitPromise=True, returnByValue=True)
        if r.get("exceptionDetails"):
            sys.exit("O painel devolveu um erro: %s" % r["exceptionDetails"].get("text", ""))
        return (r.get("result") or {}).get("value")


def main():
    for saida in (sys.stdout, sys.stderr):
        saida.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("acao", choices=["ler", "ir", "botoes", "clicar", "ferramenta", "foto"])
    ap.add_argument("alvo", nargs="?", default="")
    ap.add_argument("--porta", type=int, default=8088)
    a = ap.parse_args()
    if a.acao in ("ir", "clicar", "ferramenta", "foto") and not a.alvo:
        ap.error("falta dizer o alvo de «%s»" % a.acao)
    p, alvo = Painel(a.porta), json.dumps(a.alvo)
    if a.acao == "ir":
        if a.alvo not in ("produzir", "takes", "livre"):
            ap.error("a aba é produzir, takes ou livre")
        p.js("VIBE.nav.irAba(%s)" % alvo)
        time.sleep(2)
    if a.acao == "botoes":
        print("\n".join(p.js("[...%s.querySelectorAll('button')].filter(b=>b.offsetParent)"
                             ".map(b=>b.innerText.replace(/\\s+/g,' ').trim()).filter(Boolean)" % TELA)))
        return
    if a.acao == "foto":
        with open(a.alvo, "wb") as f:
            f.write(base64.b64decode(p.pedir("Page.captureScreenshot", format="png")["data"]))
        print("Foto salva em %s" % os.path.abspath(a.alvo))
        return
    if a.acao == "clicar":
        achados = p.js("(()=>{const q=%s.toLowerCase();let b=[...document.querySelectorAll('button')].filter(x=>x.offsetParent"
                       "&&x.innerText.replace(/\\s+/g,' ').toLowerCase().includes(q));b=b.filter(x=>!b.some(y=>y!==x&&x.contains(y)));"
                       "if(b.length===1)b[0].click();return b.map(x=>x.innerText.replace(/\\s+/g,' ').trim())})()" % alvo)
        if len(achados) != 1:
            sys.exit("Achei %d botões com esse texto: %s" % (len(achados), " | ".join(achados) or "nenhum"))
        time.sleep(2)
    if a.acao == "ferramenta":
        if not p.js("(()=>{const t=document.querySelector('.lvx-tile[data-acao='+CSS.escape(%s)+']');if(!t)return false;"
                    "t.click();return true})()" % alvo):
            sys.exit("Não achei essa ferramenta. Vá para a aba Livre antes (ir livre).")
        time.sleep(4)
    print(p.js("%s.innerText.replace(/\\n{2,}/g,'\\n')" % TELA))
    if a.acao == "ler" and p.js("!!document.querySelector('.lvx-tile')"):
        print("\nFerramentas: " + ", ".join(p.js(
            "[...document.querySelectorAll('.lvx-tile')].map(t=>t.getAttribute('data-acao'))")))


if __name__ == "__main__":
    main()
