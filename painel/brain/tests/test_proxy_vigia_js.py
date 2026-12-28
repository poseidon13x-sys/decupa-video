"""Contrato puro do modo vigia, executado no JavaScript real do painel.

O vigia NÃO cria proxy nenhum: quem cria é o Premiere (botão direito na bin →
Proxy → Criar proxies). Aqui só provamos a decisão que ele toma lendo a bin:
esperar, analisar o que já está pronto, ou fechar a decupagem.
"""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
VIGIA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "proxy-vigia.js"

PRELUDIO = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {window:{VIBE:{}}, Number, Math, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
const decidir = contexto.window.VIBE.proxyVigia.decidir;
"""


def _rodar(corpo):
    """Roda o JS de verdade do painel; explode com a saída se um assert falhar."""
    subprocess.run(
        ["node", "-e", PRELUDIO + corpo, str(VIGIA_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_vigia_decide_analisar_esperar_finalizar_e_continuar_parcial():
    _rodar(r"""
    // bin recém-lida: nada pronto -> só espera o editor criar os proxies
    let d = decidir({total:68, semProxy:68, comProxy:0, naoPode:0}, null, 0, false, 1000, 1000, 60000);
    assert.strictEqual(d.acao, "esperar");
    assert.strictEqual(d.podeContinuar, false);

    // 32 ficaram prontos -> já dá pra começar a analisar esses 32
    d = decidir({total:68, semProxy:36, comProxy:32, naoPode:0}, d, 0, false, 16000, 1000, 60000);
    assert.strictEqual(d.acao, "analisar");
    assert.strictEqual(d.novos, 32);
    assert.strictEqual(d.podeAnalisar, true);

    // já analisando: não dispara uma segunda análise por cima
    let ocupado = decidir({total:68, semProxy:36, comProxy:32}, d, 0, true, 30000, 16000, 60000);
    assert.strictEqual(ocupado.acao, "esperar");

    // parou de aparecer proxy novo há mais de 1 min -> oferece "continuar com os prontos"
    let parado = decidir({total:68, semProxy:36, comProxy:32}, d, 32, false, 80000, 16000, 60000);
    assert.strictEqual(parado.podeContinuar, true);
    assert.strictEqual(parado.acao, "esperar");

    // todos prontos: analisa o que faltava e só DEPOIS fecha (ouro/XML uma vez só)
    let completo = decidir({total:68, semProxy:0, comProxy:68}, parado, 32, false, 90000, 80000, 60000);
    assert.strictEqual(completo.acao, "analisar");
    completo = decidir({total:68, semProxy:0, comProxy:68}, completo, 68, false, 91000, 90000, 60000);
    assert.strictEqual(completo.acao, "finalizar");
    assert.strictEqual(completo.terminou, true);
    """)


def test_clipe_que_nao_aceita_proxy_nao_trava_o_vigia_pra_sempre():
    # naoPode = o Premiere não consegue fazer proxy desse clipe (ex.: codec que
    # ele não aceita). Se contássemos esses como "faltando", o vigia esperaria
    # até o fim dos tempos e a decupagem nunca fecharia.
    _rodar(r"""
    let d = decidir({total:10, semProxy:0, comProxy:7, naoPode:3}, null, 0, false, 1000, 1000, 60000);
    assert.strictEqual(d.terminou, true);
    assert.strictEqual(d.naoPode, 3);
    assert.strictEqual(d.acao, "analisar");          // ainda falta analisar os 7

    d = decidir({total:10, semProxy:0, comProxy:7, naoPode:3}, d, 7, false, 2000, 1000, 60000);
    assert.strictEqual(d.acao, "finalizar");         // os 3 sem proxy ficam de fora, e fecha
    assert.strictEqual(d.analisados, 7);
    """)


def test_bin_vazia_nunca_finaliza_sozinha():
    # bin sem vídeo nenhum: não existe "tudo pronto" — não pode disparar uma
    # decupagem de nada.
    _rodar(r"""
    const d = decidir({total:0, semProxy:0, comProxy:0, naoPode:0}, null, 0, false, 1000, 1000, 60000);
    assert.strictEqual(d.terminou, false);
    assert.strictEqual(d.acao, "esperar");
    assert.strictEqual(d.podeContinuar, false);
    """)


def test_retorno_estranho_da_bin_nao_quebra_a_conta():
    # o ExtendScript já devolveu coisa torta antes; a conta na tela ("32 de 68")
    # nunca pode virar NaN nem passar do total.
    _rodar(r"""
    const d = decidir({total:5, semProxy:"2", comProxy:99, naoPode:-4}, null, "x", false, 0, 0, 0);
    assert.strictEqual(d.total, 5);
    assert.strictEqual(d.comProxy, 5);      // nunca maior que o total
    assert.strictEqual(d.semProxy, 2);      // string virou número
    assert.strictEqual(d.naoPode, 0);       // negativo vira 0
    assert.strictEqual(d.analisados, 0);    // lixo vira 0
    assert.ok(isFinite(d.novos));

    // sem retorno nenhum (bin sumiu): espera, não finaliza
    const vazio = decidir(null, null, 0, false, 1000, 1000, 60000);
    assert.strictEqual(vazio.terminou, false);
    assert.strictEqual(vazio.acao, "esperar");
    """)


def test_proxy_que_some_da_bin_nao_conta_como_progresso():
    # editor desanexou um proxy no meio: comProxy CAI. Isso não pode virar
    # "novos" negativos nem fazer o vigia achar que terminou.
    _rodar(r"""
    let d = decidir({total:10, semProxy:4, comProxy:6, naoPode:0}, null, 0, false, 1000, 1000, 60000);
    const caiu = decidir({total:10, semProxy:6, comProxy:4, naoPode:0}, d, 6, false, 20000, 1000, 60000);
    assert.strictEqual(caiu.novos, 0);
    assert.strictEqual(caiu.mudou, true);            // mudou (pra menos) -> reinicia a espera
    assert.strictEqual(caiu.terminou, false);
    assert.strictEqual(caiu.analisados, 4);          // não conta mais analisado do que tem proxy
    assert.strictEqual(caiu.acao, "esperar");
    """)
