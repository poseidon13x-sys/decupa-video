from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
JS = (RAIZ / "extension-vibe/js/v4/grading.js").read_text(encoding="utf-8")
JSX = (RAIZ / "jsx/grading.jsx").read_text(encoding="utf-8")


def test_bloom_usa_exclusivamente_brilho_maravilhoso_e_halation_fica_separado():
    assert 'var GR_BLOOM = {' in JSX
    # O matchName e a identidade estavel do efeito; o displayName NAO e.
    # Medido ao vivo em 26/08/2026: nesta maquina o Film Impact passou a exibir o
    # efeito como «Brilho magico» em pt_BR (getVideoEffectByName("Brilho magico")
    # -> matchName AE.Impact_Wonder_Glow_FX). O nome antigo continua na lista
    # porque outras instalacoes/idiomas ainda o usam — a busca e por qualquer um.
    assert 'matches: ["AE.Impact_Wonder_Glow_FX"]' in JSX
    assert 'names: ["Brilho mágico", "Brilho maravilhoso", "Wonder Glow"]' in JSX
    assert 'var GR_HALATION = {' in JSX
    assert '_grAplicarGlow(principal.clipe, qePrincipal, GR_BLOOM' in JSX
    assert '_grAplicarGlow(halation.clipe, qeHal, GR_HALATION' in JSX


def test_preset_do_brilho_maravilhoso_reproduz_a_receita_medida_no_premiere():
    esperados = {
        "bloomIntensidade": 42,
        "bloomDestaques": 17.2,
        "bloomTamanho": 127,
        "bloomLargura": 139,
        "bloomAltura": 146,
        "bloomAngulo": 0,
        "bloomVolumetrico": 0,
        "bloomVibracao": 74,
        "bloomColorir": 0,
        "bloomQuantidadeAmbiente": 5,
        "bloomRemoverSaturacao": 23,
        "bloomAberracao": 29,
        "bloomModoMesclagem": 0,
        "bloomOpacidadeOrigem": 100,
    }
    for chave, valor in esperados.items():
        assert f"{chave}: {valor}" in JS


def test_indices_do_brilho_maravilhoso_sao_os_lidos_no_host_e_nao_os_do_vr():
    mapa = {
        4: "intensidade", 5: "destaques", 6: "tamanho", 7: "largura",
        8: "altura", 10: "angulo", 11: "volumetrico", 13: "vibracao",
        15: "colorir", 17: "quantidadeAmbiente", 18: "removerSaturacao",
        19: "aberracao", 20: "modoMesclagem", 21: "opacidadeOrigem",
    }
    for indice, chave in mapa.items():
        assert f'idx: {indice}, chave: "{chave}"' in JSX
