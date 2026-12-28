"""Contratos P2-B: comparador local de pessoa, sem biometria persistida."""
import json

import cv2
import numpy as np
import pytest


def _jpg(path, tom=80, linhas=3, colunas=4):
    imagem = np.zeros((linhas * 24, colunas * 24, 3), dtype=np.uint8)
    for indice in range(linhas * colunas):
        y, x = divmod(indice, colunas)
        imagem[y * 24:(y + 1) * 24, x * 24:(x + 1) * 24] = tom + indice * 10
    assert cv2.imwrite(str(path), imagem)
    return path


def _foto(path, tom):
    imagem = np.full((48, 48, 3), tom, dtype=np.uint8)
    assert cv2.imwrite(str(path), imagem)
    return path


def _manifesto(tmp_path, *, proxy=None):
    pasta = tmp_path / "evento"
    (pasta / "sprites" / "takes").mkdir(parents=True)
    sprite = _jpg(pasta / "sprites" / "takes" / "C0001_0.jpg")
    dados = {
        "sequencia": {"fps": 24},
        "movimento": {"schema": 1, "estado": "concluido", "vazio": False},
        "originais": {"C0001": "ORIGINAL-4K.mp4"},
        "takes": [{"src": "C0001", "in": 0, "out": 12, "pilha": "ouro",
                    "sprite": str(sprite.relative_to(pasta)).replace("\\", "/")}],
        "lixo": [],
    }
    if proxy:
        dados["proxies"] = {"C0001": proxy}
    caminho = pasta / "ACERVO_manifest.json"
    caminho.write_text(json.dumps(dados), encoding="utf-8")
    return caminho, dados


class BackendFalso:
    """Faces/embeddings deterministas; os vetores jamais saem do processo."""
    modelo = "falso-local"
    versao = "v1"
    preprocessamento = "falso-v1"

    def __init__(self, por_tom):
        self.por_tom = por_tom
        self.chamadas = []

    def analisar(self, imagem):
        tom = min(self.por_tom, key=lambda chave: abs(chave - int(round(float(imagem.mean())))))
        if abs(tom - int(round(float(imagem.mean())))) > 3:
            return []
        self.chamadas.append(tom)
        return self.por_tom[tom]


def _rosto(vetor, bbox=(1, 2, 20, 20)):
    return {"bbox": bbox, "embedding": vetor}


def _buscar(tmp_path, backend, refs, **extra):
    from brain.assunto_imagem_pessoa import buscar_pessoa

    manifesto, _ = _manifesto(tmp_path, proxy=extra.pop("proxy", None))
    return buscar_pessoa(
        [{"eventoId": "evento", "manifesto": str(manifesto)}],
        [str(ref) for ref in refs], "Carlos", backend=backend,
        cache_dir=str(tmp_path / "cache"), **extra
    )


def test_duas_referencias_agregam_e_multiplos_rostos_guardam_vencedor(tmp_path):
    r1, r2 = _foto(tmp_path / "r1.jpg", 10), _foto(tmp_path / "r2.jpg", 20)
    dados = {10: [_rosto([1, 0])], 20: [_rosto([.9, .1])]}
    for quadro in (80, 90, 100):
        dados[quadro] = [_rosto([0, 1], (3, 4, 19, 20)), _rosto([1, 0], (11, 12, 20, 21))]
    backend = BackendFalso(dados)

    achados = _buscar(tmp_path, backend, [r1, r2], limiares={"score_quadro": .8,
                       "quadros_minimos": 3, "consecutivos_minimos": 2})

    assert len(achados) == 1
    achado = achados[0]
    assert achado["status"] == "provavel_mesma_pessoa"
    assert achado["referencias"]["quantidade"] == 2
    assert achado["rostoVencedor"] == {"indice": 1, "bbox": [11, 12, 20, 21]}
    assert achado["quadroJustificativa"]["indice"] == 0
    assert achado["janelasVisiveis"] == [{"inFrame": 0, "outFrame": 72}]
    assert achado["inFrame"] == 0 and achado["outFrame"] == 288


def test_uma_referencia_reduz_confianca_e_avisa_duas_recomendadas(tmp_path):
    ref = _foto(tmp_path / "r.jpg", 10)
    dados = {10: [_rosto([1, 0])], 80: [_rosto([1, 0])], 90: [_rosto([1, 0])],
             100: [_rosto([1, 0])]}

    achado = _buscar(tmp_path, BackendFalso(dados), [ref])[0]

    assert achado["status"] == "provavel_mesma_pessoa"
    assert achado["score"] < 1
    assert "2" in achado["aviso"]
    assert achado["referencias"] == {"quantidade": 1, "hashes": achado["referencias"]["hashes"]}


def test_pico_isolado_nao_vira_ocorrencia(tmp_path):
    ref = _foto(tmp_path / "r.jpg", 10)
    dados = {10: [_rosto([1, 0])], 80: [_rosto([1, 0])],
             90: [_rosto([0, 1])], 100: [_rosto([0, 1])]}

    assert _buscar(tmp_path, BackendFalso(dados), [ref]) == []


def test_sem_rosto_no_sprite_retorna_inconclusivo_sem_abrir_original(tmp_path):
    ref = _foto(tmp_path / "r.jpg", 10)
    backend = BackendFalso({10: [_rosto([1, 0])]})
    leituras = []

    def extrator(caminho, *_args):
        leituras.append(caminho)
        tom = 10 if caminho == "ORIGINAL-4K.mp4" else 0
        return [np.full((64, 64, 3), tom, dtype=np.uint8) for _ in range(3)]

    achados = _buscar(tmp_path, backend, [ref], extrator=extrator)

    assert achados[0]["status"] == "inconclusivo"
    assert achados[0]["precisaConsentimentoOriginal"] is True
    assert leituras == []


def test_proxy_e_original_so_escalam_com_consentimento_explicito(tmp_path):
    ref = _foto(tmp_path / "r.jpg", 10)
    backend = BackendFalso({10: [_rosto([1, 0])]})
    leituras = []

    def extrator(caminho, *_args):
        leituras.append(caminho)
        tom = 10 if caminho == "ORIGINAL-4K.mp4" else 0
        return [np.full((64, 64, 3), tom, dtype=np.uint8) for _ in range(3)]

    sem = _buscar(tmp_path, backend, [ref], proxy="PROXY.mp4", extrator=extrator)
    leituras_sem_consentimento = list(leituras)
    com = _buscar(tmp_path / "com", backend, [ref], proxy="PROXY.mp4", extrator=extrator,
                      permitir_originais=True)

    assert sem[0]["status"] == "inconclusivo"
    assert "ORIGINAL-4K.mp4" not in leituras_sem_consentimento
    assert leituras == ["PROXY.mp4", "PROXY.mp4", "ORIGINAL-4K.mp4"]
    assert com[0]["status"] == "provavel_mesma_pessoa"


def test_pesos_ausentes_falham_claramente_e_cache_nao_tem_biometria(tmp_path):
    from brain.assunto_imagem_pessoa import BackendOpenCVYuNetSFace, ErroAssuntoImagem

    with pytest.raises(ErroAssuntoImagem, match="pesos.*nao encontrados"):
        BackendOpenCVYuNetSFace(str(tmp_path / "yunet.onnx"), str(tmp_path / "sface.onnx")).preparar()

    ref = _foto(tmp_path / "r.jpg", 10)
    dados = {10: [_rosto([1, 0])], 80: [_rosto([1, 0])], 90: [_rosto([1, 0])],
             100: [_rosto([1, 0])]}
    _buscar(tmp_path / "cache-safe", BackendFalso(dados), [ref])
    conteudo = "\n".join(p.read_text(encoding="utf-8") for p in (tmp_path / "cache-safe" / "cache").rglob("*.json"))
    assert "embedding" not in conteudo and "foto" not in conteudo


def test_modo_e_manifesto_hostil_falham_com_erro_do_dominio(tmp_path):
    from brain.assunto_imagem_pessoa import ErroAssuntoImagem, buscar_pessoa

    ref = _foto(tmp_path / "r.jpg", 10)
    with pytest.raises(ErroAssuntoImagem, match="pessoa"):
        buscar_pessoa([], [str(ref)], "Carlos", modo="parecido", backend=BackendFalso({}),
                      cache_dir=str(tmp_path / "cache"))
    caminho, dados = _manifesto(tmp_path / "hostil")
    dados["movimento"] = {"estado": "rodando"}
    caminho.write_text(json.dumps(dados), encoding="utf-8")
    with pytest.raises(ErroAssuntoImagem, match="Movimento"):
        buscar_pessoa([{"eventoId": "e", "manifesto": str(caminho)}], [str(ref)], "Carlos",
                      backend=BackendFalso({}), cache_dir=str(tmp_path / "cache-hostil"))


def test_embedding_incompativel_falha_em_vez_de_inventar_score(tmp_path):
    from brain.assunto_imagem_pessoa import ErroAssuntoImagem

    ref = _foto(tmp_path / "r.jpg", 10)
    dados = {10: [_rosto([1, 0])], 80: [_rosto([1, 0, 0])], 90: [_rosto([1, 0, 0])],
             100: [_rosto([1, 0, 0])]}
    with pytest.raises(ErroAssuntoImagem, match="embeddings"):
        _buscar(tmp_path, BackendFalso(dados), [ref])


def test_backend_real_exige_aceite_explicito_da_licenca_dos_pesos(tmp_path):
    from brain.assunto_imagem_pessoa import BackendOpenCVYuNetSFace, ErroAssuntoImagem

    yunet, sface = tmp_path / "yunet.onnx", tmp_path / "sface.onnx"
    yunet.write_bytes(b"peso-yunet")
    sface.write_bytes(b"peso-sface")
    with pytest.raises(ErroAssuntoImagem, match="licenca"):
        BackendOpenCVYuNetSFace(str(yunet), str(sface)).preparar()
    with pytest.raises(ErroAssuntoImagem, match="calibr"):
        BackendOpenCVYuNetSFace(str(yunet), str(sface), licenca_confirmada=True).preparar()


def test_proxy_usa_extrator_local_padrao_sem_precisar_ler_original(tmp_path, monkeypatch):
    import brain.assunto_imagem_pessoa as P

    ref = _foto(tmp_path / "r.jpg", 10)
    backend = BackendFalso({10: [_rosto([1, 0])]})
    leituras = []

    def extrator(caminho, *_args):
        leituras.append(caminho)
        return [np.full((64, 64, 3), 10, dtype=np.uint8) for _ in range(3)]

    monkeypatch.setattr(P, "_extrair_opencv", extrator)
    achado = _buscar(tmp_path, backend, [ref], proxy="PROXY.mp4")[0]

    assert achado["status"] == "provavel_mesma_pessoa"
    assert leituras == ["PROXY.mp4"]


def test_prova_ampliada_guarda_hash_e_tempo_do_quadro_real_usado(tmp_path):
    import brain.assunto_imagem_pessoa as P

    ref = _foto(tmp_path / "r.jpg", 10)
    backend = BackendFalso({10: [_rosto([1, 0])]})
    ampliado = np.full((64, 64, 3), 10, dtype=np.uint8)

    achado = _buscar(tmp_path, backend, [ref], permitir_originais=True,
                     extrator=lambda *_: [ampliado.copy() for _ in range(3)])[0]

    assert achado["quadroJustificativa"]["tempoFonte"] == pytest.approx(2.4)
    assert achado["quadroJustificativa"]["hash"] == P._hash_quadro(ampliado)


def test_original_ja_autorizado_mas_sem_rosto_nao_pede_o_mesmo_consentimento(tmp_path):
    ref = _foto(tmp_path / "r.jpg", 10)
    backend = BackendFalso({10: [_rosto([1, 0])]})
    sem_rosto = lambda *_: [np.zeros((64, 64, 3), dtype=np.uint8) for _ in range(3)]

    inconclusivo = _buscar(tmp_path, backend, [ref], permitir_originais=True,
                           extrator=sem_rosto)[0]

    assert inconclusivo["status"] == "inconclusivo"
    assert inconclusivo["precisaConsentimentoOriginal"] is False
