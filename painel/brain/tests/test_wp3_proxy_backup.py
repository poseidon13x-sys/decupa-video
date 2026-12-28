# -*- coding: utf-8 -*-
"""WP3 — card PROXY + backup com identidade do material (gravação de 25/08).
Pins de fonte; o comportamento vivo é provado no Premiere (aceite do WP3)."""
from __future__ import annotations

import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
V4 = ROOT / "extension-vibe" / "js" / "v4"


def _js(nome: str) -> str:
    return (V4 / nome).read_text(encoding="utf-8")


def _py(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def test_a_fila_nao_apaga_as_acoes_leves_do_card_proxy():
    fila = _js("produzir-fila.js")
    card = _js("produzir-proxies.js")
    assert 'f.getAttribute("data-fila") === "mantem"' in fila
    assert 'cta.setAttribute("data-fila", "mantem");' in card, "o CTA de vincular sobrevive à Fila"
    assert "serão gerados ao disparar a fila" in card, "dentro da Fila a intenção fica visível"
    assert "function corpo(sit, st, opts)" in card
    assert 'var naFila = !!(opts && opts.configOnly);' in card


def test_o_card_tem_os_quatro_grupos_e_recusa_o_proprio_original():
    card = _js("produzir-proxies.js")
    assert "function grupos(st)" in card
    assert '" só fala (dispensa)"' in card
    assert '"o próprio original — não vale"' in card
    assert "Esse é o próprio original — o proxy é outro arquivo, menor" in card
    assert 'par.via === "escolhido" ? "escolhido por você"' in card


def test_padrao_e_copy_da_qualidade_sao_verdadeiros_no_windows():
    card = _js("produzir-proxies.js")
    largada = _js("largada.js")
    assert 'codec: "h264",' in card and 'escala: "quarto",' in card
    assert "no Windows é gerado só pelo processador" in card
    assert "a análise de movimento roda a 480 px sobre o proxy" in card
    assert '{ id: "quarto", nome: "Um quarto (recomendado)" }' in largada
    # a régua da análise continua fixa em 480 px (é o que faz 1/4 bastar)
    assert "flow_scale=480, target_fps=10" in _py("brain/decupar_pipeline.py")


def test_rotulo_proxy_no_lugar_de_gerar_proxies():
    assert '{ k: "proxies", rot: "PROXY",' in _js("produzir-fila.js")
    assert 'titulo: "PROXY",' in _js("largada-ui.js")
    assert 'nome: "PROXY"' in _js("produzir.js")
    assert "marque PROXY." in _js("largada.js")


def test_corrente_leva_os_proxies_e_adota_antes_de_gerar():
    corrente = _py("brain/corrente.py")
    assert "def _copiar_proxies_do_cartao(self, selecao, mapa):" in corrente
    assert "def _pares_explicitos(self):" in corrente
    assert 'r = _gerar.adotar_caminho(caminho, proxy_explicito, probe, "vinculo")' in corrente
    assert '"dispensado_fala"' in corrente
    # wp7a: a mesma auditoria do lote inteiro, agora cancelável e sem reler o cartão
    assert 'resultado = _conferir_backup.conferir_lote(' in corrente
    assert 'mapa_total, andar, cancelado=self._pediram_cancelar,' in corrente
    assert '"proxies": len(mapa_proxies)' in corrente
