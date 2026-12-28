"""
Medicao de cadeia de cor por imagem-identidade (Hald CLUT).

A ideia: em vez de tentar reproduzir a matematica de cada efeito, a gente
FOTOGRAFA a cadeia inteira. Monta uma imagem que contem todas as cores da
grade, passa ela pela pilha de efeitos real do Premiere, exporta um quadro e
le de volta. O que sai e a cadeia medida -- inclusive a matematica proprietaria
da Adobe (Realces/Brancos/Contraste), que nao da pra deduzir de formula.

Duas etapas, nessa ordem, e a primeira NAO e opcional:

  1. gerar  -> imagem identidade
  2. medir com a pilha DESLIGADA -> tem que voltar identica. Se nao voltar, o
     gerenciamento de cor do export esta mexendo e qualquer .cube gerado a
     partir dai estaria errado.
  3. so entao medir com a pilha LIGADA -> vira .cube

A grade fica em 16 bits porque os pontos de uma grade 65 (k/64) nao caem em
valores exatos de 8 bits -- medir em 8 bits erraria ja na ENTRADA, antes de
qualquer efeito.
"""

from __future__ import annotations

import argparse
import os

import cv2
import numpy as np

LARGURA_SEQ = 1080
ALTURA_SEQ = 1920
TAM = 65          # tamanho da grade (65^3)
POR_LINHA = 16    # fatias de azul por linha de ladrilhos


def _layout(tam=TAM, por_linha=POR_LINHA):
    """Onde cada fatia de azul mora na imagem. Devolve (largura, altura, posicoes)."""
    linhas = (tam + por_linha - 1) // por_linha
    larg = por_linha * tam
    alt = linhas * tam
    if larg > LARGURA_SEQ or alt > ALTURA_SEQ:
        raise ValueError(f"grade {tam}^3 nao cabe em {LARGURA_SEQ}x{ALTURA_SEQ}")
    pos = [((b % por_linha) * tam, (b // por_linha) * tam) for b in range(tam)]
    return larg, alt, pos


def gerar(caminho, tam=TAM):
    """
    Escreve a imagem identidade, do tamanho exato da sequencia.

    Ser do tamanho exato da sequencia mata a duvida de escala: o Premiere nao
    tem o que redimensionar, entao um pixel da imagem e um pixel do quadro.
    Qualquer reamostragem contaminaria a medicao.
    """
    _, _, pos = _layout(tam)
    img = np.zeros((ALTURA_SEQ, LARGURA_SEQ, 3), dtype=np.uint16)

    eixo = np.arange(tam, dtype=np.float64) / (tam - 1)
    cod = np.round(eixo * 65535.0).astype(np.uint16)   # erro <= 7.6e-6, desprezivel

    for b in range(tam):
        x0, y0 = pos[b]
        fatia = np.empty((tam, tam, 3), dtype=np.uint16)
        fatia[:, :, 2] = cod[np.newaxis, :]   # R varia na coluna
        fatia[:, :, 1] = cod[:, np.newaxis]   # G varia na linha
        fatia[:, :, 0] = cod[b]               # B é a fatia
        img[y0:y0 + tam, x0:x0 + tam] = fatia   # cv2 = BGR

    cv2.imwrite(caminho, img, [cv2.IMWRITE_PNG_COMPRESSION, 1])
    return caminho


def ler_grade(caminho, tam=TAM):
    """Le a imagem exportada e devolve (tam^3, 3) em float 0..1, ordem B->G->R."""
    img = cv2.imread(caminho, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise FileNotFoundError(caminho)
    if img.ndim != 3 or img.shape[2] < 3:
        raise ValueError(f"{caminho}: esperava RGB, veio shape {img.shape}")
    if img.shape[0] < ALTURA_SEQ or img.shape[1] < LARGURA_SEQ:
        raise ValueError(f"{caminho}: {img.shape[1]}x{img.shape[0]} menor que a sequencia")

    prof = 65535.0 if img.dtype == np.uint16 else 255.0
    _, _, pos = _layout(tam)
    out = np.empty((tam ** 3, 3), dtype=np.float64)
    for b in range(tam):
        x0, y0 = pos[b]
        bloco = img[y0:y0 + tam, x0:x0 + tam, :3].astype(np.float64) / prof
        bloco = bloco[:, :, ::-1]                       # BGR -> RGB
        out[b * tam * tam:(b + 1) * tam * tam] = bloco.reshape(-1, 3)
    return out, (8 if prof == 255.0 else 16)


def identidade(tam=TAM):
    """A mesma grade que `gerar` escreve, em float -- a verdade a comparar."""
    eixo = np.round(np.arange(tam) / (tam - 1) * 65535.0) / 65535.0
    b, g, r = np.meshgrid(eixo, eixo, eixo, indexing="ij")
    return np.stack([r, g, b], axis=-1).reshape(-1, 3)


def conferir_identidade(caminho, tam=TAM):
    """
    O teste que decide se a medicao vale alguma coisa.

    Exporta-se a imagem com a pilha de efeitos DESLIGADA. Se o que volta nao for
    a propria imagem, alguma coisa no caminho (gerenciamento de cor, faixa
    limitada, reamostragem, subamostragem de croma) esta alterando pixel -- e ai
    o .cube medido carregaria esse erro pra sempre.
    """
    lido, prof = ler_grade(caminho, tam)
    esperado = identidade(tam)
    d = np.abs(lido - esperado)
    return {
        "profundidade": prof,
        "erro_medio": float(d.mean()),
        "erro_max": float(d.max()),
        "erro_p999": float(np.percentile(d, 99.9)),
        "pior_ponto": {
            "entrada": esperado[int(d.max(axis=1).argmax())].tolist(),
            "lido": lido[int(d.max(axis=1).argmax())].tolist(),
        },
        # tolerancia = meio codigo de 8 bits. Acima disso nao e arredondamento.
        "limpo": bool(d.max() <= (0.5 / 255.0)),
    }


def subamostrar(tabela, tam, novo):
    """
    Reduz a grade sem interpolar NENHUMA vez.

    So funciona quando os nos do grid menor sao um subconjunto exato do maior --
    ex.: 65 -> 33, porque 65 = 2*33-1 e entao k/32 == 2k/64. Fora desse caso a
    conta esta errada e a funcao recusa em vez de devolver lixo silencioso.
    """
    passo = (tam - 1) / (novo - 1)
    if abs(passo - round(passo)) > 1e-9:
        raise ValueError(f"{tam} -> {novo} nao e subconjunto exato do grid")
    passo = int(round(passo))
    idx = np.arange(novo) * passo
    cubo = tabela.reshape(tam, tam, tam, 3)          # [b][g][r]
    return cubo[np.ix_(idx, idx, idx)].reshape(-1, 3)


def escrever_cube(caminho, tabela, tam, titulo):
    """
    Grava .cube. A tabela entra na ordem B->G->R (como a imagem foi montada);
    o formato .cube quer o VERMELHO variando mais rapido, que e exatamente essa
    mesma ordem lida ao contrario -- por isso nao ha transposicao aqui.

    CRLF, nao LF: o Premiere ignora .cube com quebra de linha unix -- em
    silencio, sem erro, o efeito so nao faz nada. Os .cube que funcionam aqui
    (de terceiros) sao todos CRLF. Linha em branco entre as diretivas
    pelo mesmo motivo: e o formato que os arquivos aceitos usam.
    """
    tabela = np.clip(tabela, 0.0, 1.0)
    linhas = [f'TITLE "{titulo}"', "", f"LUT_3D_SIZE {tam}", ""]
    linhas += [f"{r:.6f} {g:.6f} {b:.6f}" for r, g, b in tabela]
    os.makedirs(os.path.dirname(caminho) or ".", exist_ok=True)
    with open(caminho, "w", encoding="ascii", newline="\r\n") as f:
        f.write("\n".join(linhas) + "\n")
    return caminho


def _relatorio(medido, tam):
    """Numeros que dizem se o LUT medido presta, antes de encostar no Premiere."""
    ident = identidade(tam)
    cinza = np.abs(ident[:, 0] - ident[:, 1]) < 1e-9
    cinza &= np.abs(ident[:, 1] - ident[:, 2]) < 1e-9
    rampa = medido[cinza]
    luma = rampa @ np.array([0.2126, 0.7152, 0.0722])
    desvio = rampa.max(axis=1) - rampa.min(axis=1)
    return {
        "preto": medido[0].tolist(),
        "branco": medido[-1].tolist(),
        "desvio_neutro_max": float(desvio.max()),
        "violacoes_monotonia": int((np.diff(luma) < -1e-6).sum()),
        "fora_de_faixa": int(((medido < 0) | (medido > 1)).sum()),
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("acao", choices=["gerar", "conferir", "medir"])
    ap.add_argument("caminho")
    ap.add_argument("--saida", action="append", default=[])
    ap.add_argument("--tamanho", type=int, default=TAM)
    ap.add_argument("--titulo", default="CLIENTE grading (medido)")
    a = ap.parse_args()

    if a.acao == "gerar":
        print("imagem identidade:", gerar(a.caminho, a.tamanho))
        larg, alt, _ = _layout(a.tamanho)
        print(f"  grade {a.tamanho}^3 ocupa {larg}x{alt} do topo-esquerda de "
              f"{LARGURA_SEQ}x{ALTURA_SEQ}, 16 bits")

    elif a.acao == "conferir":
        r = conferir_identidade(a.caminho, a.tamanho)
        print(f"  profundidade lida : {r['profundidade']} bits")
        print(f"  erro medio        : {r['erro_medio']:.8f}")
        print(f"  erro maximo       : {r['erro_max']:.8f}")
        print(f"  erro p99.9        : {r['erro_p999']:.8f}")
        print(f"  pior ponto        : {r['pior_ponto']}")
        print("  VEREDITO          :", "LIMPO — pode medir" if r["limpo"]
              else "SUJO — o export esta alterando pixel, NAO medir")

    else:
        medido, prof = ler_grade(a.caminho, a.tamanho)
        rel = _relatorio(medido, a.tamanho)
        print(f"  profundidade lida : {prof} bits")
        for k, v in rel.items():
            print(f"  {k:<18}: {v}")
        for s in (a.saida or ["grading-medido.cube"]):
            print("  gravado:", escrever_cube(s, medido, a.tamanho, a.titulo))
