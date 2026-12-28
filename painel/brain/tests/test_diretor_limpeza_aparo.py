# -*- coding: utf-8 -*-
"""Limpeza da região nova (criar_sequencia.jsx) fora do modo região --
achado ao vivo, Rodada 4B, escalação 3: grade digitada mais curta que um
clipe já existente na sequência abre um buraco na cauda desse clipe.

Reprodução ao vivo: grade Alesso digitada em 25s sobre a base
DECUPADO_OURO_01 (clipe "FALA 3" de 8,508s a 33,784s, maior que a janela).
«Criar ideia irmã» monta a «DECUPADO_OURO_01 [IDEIA J]» com um buraco de
vídeo de 24,983s a 33,784s (8,8s) -- a mesma faixa numérica da escalação 3
original. Com a MESMA base e a grade normal (duração = música inteira,
0:00->2:51), a mesma operação fecha 182 clipes de vídeo sem nenhum buraco:
o defeito só existe quando a grade é mais curta que um clipe pré-existente.

Causa: a limpeza (comentário "0) LIMPA", fora do modo região) usa
_sobrepoe(a1, b1, regIni, regFim) -- QUALQUER sobreposição -- pra decidir
`cV.remove(false, false)`. O modal da própria montagem promete "sua trilha
sonora fica" / "o resto não muda"; mas um clipe que começa DENTRO da janela
nova e termina DEPOIS dela é apagado por INTEIRO, inclusive a parte depois
da janela que não pertence ao plano -- ninguém replanta ali, sobra vazio.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
APLICADOR = RAIZ / "jsx" / "criar_sequencia.jsx"


def _jsx():
    return APLICADOR.read_text(encoding="utf-8")


def test_funcao_de_decisao_da_limpeza_existe_e_esta_fiada_no_loop():
    jsx = _jsx()
    assert "function _decisaoLimpeza" in jsx
    trecho = jsx[jsx.index("// 0) LIMPA"):jsx.index("var limpezaCompleta")]
    assert "_decisaoLimpeza(a1, b1, regIni, regFim, modoRegiao, tolMontagem)" in trecho
    assert "apararInicio" in trecho
    assert "apararFim" in trecho
    # o remove() incondicional de antes (RED) não pode sobreviver escondido
    assert 'cV.remove(false, false); limpos++; } catch (eR) {}\n            }\n' not in trecho


def test_decisao_de_limpeza_apara_em_vez_de_apagar_sobra_parcial():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const jsxPath = process.argv[1];
const src = fs.readFileSync(jsxPath, "utf8").replace(/^#.*$/mg, "");
const iInicio = src.indexOf("function _sobrepoe");
const iFim = src.indexOf("function _fotografarItem");
assert.ok(iInicio > 0 && iFim > iInicio, "não achei _sobrepoe.._decisaoLimpeza no aplicador");
const trecho = src.slice(iInicio, iFim);
const context = {};
vm.createContext(context);
vm.runInContext(trecho, context, { filename: jsxPath });
const D = context._decisaoLimpeza;
const TOL = 0.02;

// achado ao vivo (R4B): clipe comeca DENTRO da janela nova [0,24.983] e so'
// termina DEPOIS (33.784, como o FALA 3 real) -- tem que APARAR o inicio
// (guardar a cauda), nao remover tudo.
assert.strictEqual(D(8.508, 33.784, 0, 24.983, false, TOL), "apararInicio");

// espelho: comeca ANTES da janela e termina DENTRO dela -- apara o fim
// (guarda a cabeca).
assert.strictEqual(D(-5, 10, 0, 24.983, false, TOL), "apararFim");

// inteiro dentro da janela -- remove como sempre (sem sobra pra guardar).
assert.strictEqual(D(2, 10, 0, 24.983, false, TOL), "remove");

// atravessa os DOIS lados (maior que a janela inteira) -- sem parte segura
// unica pra guardar de um so' lado; mantem o comportamento de hoje.
assert.strictEqual(D(-5, 40, 0, 24.983, false, TOL), "remove");

// toca exatamente na fronteira (sem sobrepor de verdade) -- decisao so'
// importa quando ha overlap real; aqui e' o proprio contrato de _sobrepoe
// que ja filtra isso antes de chamar _decisaoLimpeza no loop real, mas a
// funcao pura precisa continuar segura (nao aparar pra um tamanho negativo).
assert.strictEqual(D(24.983, 30, 0, 24.983, false, TOL), "apararInicio");

// modo regiao: contrato de seguranca antigo intocado -- sempre remove (a
// contencao ja foi validada antes de chegar aqui, por _inteiroNaRegiao).
assert.strictEqual(D(8.508, 33.784, 0, 24.983, true, TOL), "remove");
'''
    subprocess.run(
        ["node", "-e", harness, str(APLICADOR)], cwd=RAIZ, check=True,
        capture_output=True, text=True,
    )
