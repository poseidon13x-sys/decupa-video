"""Contratos P2-A: busca neutra por coisa parecida nos sprites do movimento."""
import json
from pathlib import Path

import cv2
import numpy as np
import pytest


def _jpg(path, tone=80, rows=3, cols=4):
    """Sprite pequeno, mas JPEG real: cv2 e' o leitor ja usado pelo cerebro."""
    image = np.zeros((rows * 18, cols * 20, 3), dtype=np.uint8)
    for index in range(rows * cols):
        y, x = divmod(index, cols)
        image[y * 18:(y + 1) * 18, x * 20:(x + 1) * 20] = tone + index
    assert cv2.imwrite(str(path), image)
    return path


def _manifesto(tmp_path, nome, *, takes=None, lixo=None, pronto=True, fps=24):
    pasta = tmp_path / nome
    (pasta / "sprites" / "takes").mkdir(parents=True)
    sprite = _jpg(pasta / "sprites" / "takes" / "C0001_0.jpg")
    dados = {
        "sequencia": {"fps": fps},
        "movimento": {"schema": 1, "estado": "concluido", "vazio": False} if pronto else {},
        "originais": {"C0001": "F:/" + nome + "/C0001.MP4"},
        "takes": takes if takes is not None else [
            {"src": "C0001", "in": 0, "out": 12, "pilha": "ouro",
             "sprite": str(sprite.relative_to(pasta)).replace("\\", "/")}
        ],
        "lixo": lixo if lixo is not None else [],
    }
    caminho = pasta / "ACERVO_manifest.json"
    caminho.write_text(json.dumps(dados), encoding="utf-8")
    return caminho, dados


def _resposta(scores):
    return {"choices": [{"message": {"content": json.dumps({"quadros": [
        {"indice": indice, "score": score} for indice, score in enumerate(scores)
    ]})}}]}


def _buscar(eventos, referencia, cache, monkeypatch, scores, chamadas):
    from brain import assunto_imagem as AI
    from brain.visao import juiz_openrouter as juiz

    def transporte(modelo, content, chave):
        chamadas.append((modelo, content, chave))
        return _resposta(scores)

    monkeypatch.setattr(juiz, "post_com_cache", transporte)
    return AI.buscar_parecido(eventos, [str(referencia)], "Bolo",
                               modelo="modelo-teste", versao="2026-07",
                               limiares={"score_quadro": 0.7, "quadros_minimos": 3,
                                          "consecutivos_minimos": 2},
                               cache_dir=str(cache))


def test_enumera_as_quatro_pilhas_e_acha_tambem_so_no_lixo(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI

    manifesto, dados = _manifesto(tmp_path, "evento-a")
    sprite = dados["takes"][0]["sprite"]
    dados["takes"] = [
        dict(dados["takes"][0], pilha="ouro"),
        dict(dados["takes"][0], src="C0002", pilha="variacao"),
        dict(dados["takes"][0], src="C0003", pilha="duvida"),
    ]
    dados["originais"].update({"C0002": "F:/evento-a/C0002.MP4", "C0003": "F:/evento-a/C0003.MP4"})
    dados["lixo"] = [dict(dados["takes"][0], src="C0004", sprite=sprite)]
    dados["originais"]["C0004"] = "F:/evento-a/C0004.MP4"
    manifesto.write_text(json.dumps(dados), encoding="utf-8")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []

    achados = _buscar([{"eventoId": "evento-a", "manifesto": str(manifesto)}], referencia,
                       tmp_path / "cache", monkeypatch, [0.8] * 12, chamadas)

    assert [a["pilhaEfetiva"] for a in achados] == ["ouro", "variacao", "duvida", "descartado"]
    assert all(a["eventoId"] == "evento-a" and a["manifesto"] == str(manifesto) for a in achados)
    assert all(a["inFrame"] == 0 and a["outFrame"] == 288 for a in achados)
    assert all(a["metodo"] == AI.METODO_PARECIDO for a in achados)
    assert all(a["janelasVisiveis"] for a in achados)
    # O mesmo sprite reaproveita a resposta; isso nao muda as quatro ocorrencias.
    assert len(chamadas) == 1


def test_identidade_canonica_inclui_evento_orig_e_frame_nao_basename(tmp_path, monkeypatch):
    primeiro, _ = _manifesto(tmp_path, "evento-a")
    segundo, _ = _manifesto(tmp_path, "evento-b")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []

    achados = _buscar([
        {"id": "A", "caminho": str(primeiro)},
        {"eventoId": "B", "manifesto": str(segundo)},
    ], referencia, tmp_path / "cache", monkeypatch, [0.85] * 12, chamadas)

    assert [(a["eventoId"], a["orig"], a["inFrame"]) for a in achados] == [
        ("A", "F:/evento-a/C0001.MP4", 0), ("B", "F:/evento-b/C0001.MP4", 0)
    ]
    assert len({(a["eventoId"], a["orig"], a["inFrame"]) for a in achados}) == 2


def test_payload_entrega_referencias_e_doze_celulas_separadas(tmp_path, monkeypatch):
    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []

    _buscar([{"eventoId": "e", "manifesto": str(manifesto)}], referencia,
            tmp_path / "cache", monkeypatch, [0.8] * 12, chamadas)

    _modelo, content, _chave = chamadas[0]
    imagens = [parte for parte in content if parte.get("type") == "image_url"]
    assert len(imagens) == 13  # uma referencia + doze quadros, nunca o mosaico inteiro
    assert len({parte["image_url"]["url"] for parte in imagens[1:]}) == 12


def test_contagem_e_continuidade_recusam_pico_isolado_alto(tmp_path, monkeypatch):
    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []

    achados = _buscar([{"eventoId": "e", "manifesto": str(manifesto)}], referencia,
                       tmp_path / "cache", monkeypatch,
                       [0.99, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1], chamadas)
    assert achados == []

    achados = _buscar([{"eventoId": "e", "manifesto": str(manifesto)}], referencia,
                       tmp_path / "outro-cache", monkeypatch,
                       [0.1, 0.1, 0.82, 0.84, 0.86, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1], chamadas)
    assert len(achados) == 1
    assert achados[0]["quadroJustificativa"]["indice"] == 4
    assert achados[0]["janelasVisiveis"] == [{"inFrame": 48, "outFrame": 120}]


def test_janelas_visiveis_separadas_ficam_dentro_do_take(tmp_path, monkeypatch):
    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []

    achados = _buscar([{"eventoId": "e", "manifesto": str(manifesto)}], referencia,
                       tmp_path / "cache", monkeypatch,
                       [0.8, 0.81, 0.82, 0.1, 0.1, 0.83, 0.84, 0.85, 0.1, 0.1, 0.1, 0.1], chamadas)

    assert achados[0]["janelasVisiveis"] == [
        {"inFrame": 0, "outFrame": 72}, {"inFrame": 120, "outFrame": 192}
    ]
    assert all(0 <= janela["inFrame"] < janela["outFrame"] <= 288
               for janela in achados[0]["janelasVisiveis"])


def test_janelas_usam_fps_real_do_take_sem_mudar_identidade_do_evento(
        tmp_path, monkeypatch):
    manifesto, dados = _manifesto(tmp_path, "evento", fps=30)
    dados["takes"][0].update({"in": 1, "out": 5, "fps_origem": 60})
    manifesto.write_text(json.dumps(dados), encoding="utf-8")
    referencia = _jpg(tmp_path / "referencia.jpg")

    achado = _buscar(
        [{"eventoId": "e", "manifesto": str(manifesto)}], referencia,
        tmp_path / "cache", monkeypatch, [0.8] * 12, [])[0]

    # A identidade persiste na cadência do manifesto (compatível com projetos
    # existentes); as janelas que viram TEMPO usam a cadência real do bruto.
    assert (achado["inFrame"], achado["outFrame"]) == (30, 150)
    assert achado["janelasVisiveis"] == [{"inFrame": 60, "outFrame": 300}]
    assert achado["janelasFps"] == 60


def test_cache_hit_e_invalida_por_modelo_versao_e_preprocessamento(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI
    from brain.visao import juiz_openrouter as juiz

    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []
    eventos = [{"eventoId": "e", "manifesto": str(manifesto)}]
    monkeypatch.setattr(juiz, "post_com_cache", lambda *args: (chamadas.append(args) or _resposta([0.8] * 12)))
    comum = dict(limiares={"score_quadro": .7, "quadros_minimos": 3, "consecutivos_minimos": 2},
                 cache_dir=str(tmp_path / "cache"))

    AI.buscar_parecido(eventos, [str(referencia)], "Bolo", modelo="m1", versao="v1", **comum)
    AI.buscar_parecido(eventos, [str(referencia)], "Bolo", modelo="m1", versao="v1", **comum)
    AI.buscar_parecido(eventos, [str(referencia)], "Bolo", modelo="m2", versao="v1", **comum)
    AI.buscar_parecido(eventos, [str(referencia)], "Bolo", modelo="m1", versao="v2", **comum)
    AI.buscar_parecido(eventos, [str(referencia)], "Bolo", modelo="m1", versao="v1",
                       preprocessamento="sprite-4x3-v2", **comum)
    recalculado = AI.buscar_parecido(
        eventos, [str(referencia)], "Bolo", modelo="m1", versao="v1",
        limiares={"score_quadro": .85, "quadros_minimos": 3, "consecutivos_minimos": 2},
        cache_dir=comum["cache_dir"])

    # Limiar invalida o resultado agregado, nao a resposta visual bruta: recalcula
    # localmente sem pagar/chamar a visao outra vez.
    assert recalculado == []
    assert len(chamadas) == 4
    assert (tmp_path / "cache" / "referencias").is_dir()
    assert (tmp_path / "cache" / "quadros").is_dir()
    assert (tmp_path / "cache" / "respostas").is_dir()


@pytest.mark.parametrize("modo", ["pessoa", "outro", ""])
def test_recusa_modo_que_nao_seja_parecido(tmp_path, modo):
    from brain import assunto_imagem as AI

    referencia = _jpg(tmp_path / "referencia.jpg")
    with pytest.raises(AI.ErroAssuntoImagem, match="parecido"):
        AI.buscar_parecido([], [str(referencia)], "Bolo", modo=modo, cache_dir=str(tmp_path / "cache"))


def test_recusa_manifesto_movimento_invalido_ou_vazio_e_aceita_lixo_sozinho(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI

    invalido, _ = _manifesto(tmp_path, "invalido", pronto=False)
    vazio, dados = _manifesto(tmp_path, "vazio", takes=[], lixo=[])
    dados["movimento"]["vazio"] = True
    vazio.write_text(json.dumps(dados), encoding="utf-8")
    lixo, dados = _manifesto(tmp_path, "lixo", takes=[], lixo=[])
    dados["lixo"] = [{"src": "C0001", "in": 1, "out": 3,
                      "sprite": "sprites/takes/C0001_0.jpg"}]
    lixo.write_text(json.dumps(dados), encoding="utf-8")
    referencia = _jpg(tmp_path / "referencia.jpg")
    for caminho in (invalido, vazio):
        with pytest.raises(AI.ErroAssuntoImagem):
            AI.buscar_parecido([{"eventoId": "e", "manifesto": str(caminho)}], [str(referencia)],
                                "Bolo", cache_dir=str(tmp_path / "cache"))

    chamadas = []
    achados = _buscar([{"eventoId": "e", "manifesto": str(lixo)}], referencia,
                       tmp_path / "cache-lixo", monkeypatch, [0.8] * 12, chamadas)
    assert [a["pilhaEfetiva"] for a in achados] == ["descartado"]


def test_json_hostil_declara_busca_inconclusiva_e_nao_vaza_escrita_no_manifesto(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI
    from brain.visao import juiz_openrouter as juiz

    manifesto, antes = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    monkeypatch.setattr(juiz, "post_com_cache", lambda *_: {
        "choices": [{"message": {"content": '{"quadros":[{"indice":0,"score":99}],"injecao":true}'}}]
    })

    with pytest.raises(AI.ErroAssuntoImagem, match="resposta.*invalida"):
        AI.buscar_parecido([{"eventoId": "e", "manifesto": str(manifesto)}], [str(referencia)], "Bolo",
                            cache_dir=str(tmp_path / "cache"))
    assert json.loads(manifesto.read_text(encoding="utf-8")) == antes


def test_nome_do_assunto_participa_da_chave_da_resposta(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI
    from brain.visao import juiz_openrouter as juiz

    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []
    monkeypatch.setattr(juiz, "post_com_cache", lambda *args: (chamadas.append(args) or _resposta([.8] * 12)))
    comum = dict(modelo="m", versao="v", cache_dir=str(tmp_path / "cache"))

    AI.buscar_parecido([{"eventoId": "e", "manifesto": str(manifesto)}], [str(referencia)], "Bolo", **comum)
    AI.buscar_parecido([{"eventoId": "e", "manifesto": str(manifesto)}], [str(referencia)], "Camisa", **comum)

    assert len(chamadas) == 2


def test_identidade_canonica_deduplica_path_equivalente_e_arredonda_frame_como_js(tmp_path, monkeypatch):
    manifesto, dados = _manifesto(tmp_path, "evento", takes=[])
    sprite = "sprites/takes/C0001_0.jpg"
    dados["originais"] = {"A": "F:\\Evento\\C0001.MP4", "B": "f:/evento/c0001.mp4"}
    dados["takes"] = [
        {"src": "A", "in": .4375, "out": 1.4375, "pilha": "ouro", "sprite": sprite},
        {"src": "B", "in": .4375, "out": 1.4375, "pilha": "ouro", "sprite": sprite},
    ]
    manifesto.write_text(json.dumps(dados), encoding="utf-8")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []

    achados = _buscar([{"eventoId": "E", "manifesto": str(manifesto)}], referencia,
                       tmp_path / "cache", monkeypatch, [.8] * 12, chamadas)

    assert len(achados) == 1
    assert achados[0]["inFrame"] == 11


def test_quadro_justificativa_vem_da_evidencia_continua_nao_do_pico_isolado(tmp_path, monkeypatch):
    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []

    achados = _buscar([{"eventoId": "e", "manifesto": str(manifesto)}], referencia,
                       tmp_path / "cache", monkeypatch,
                       [.99, .1, .1, .8, .81, .82, .1, .1, .1, .1, .1, .1], chamadas)

    assert achados[0]["quadroJustificativa"]["indice"] == 5


def test_zero_achados_e_entrada_de_manifesto_invalida_sao_honestos(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI

    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []
    assert _buscar([{"eventoId": "e", "manifesto": str(manifesto)}], referencia,
                   tmp_path / "cache", monkeypatch, [0.01] * 12, chamadas) == []

    (tmp_path / "torto.json").write_text("[]", encoding="utf-8")
    with pytest.raises(AI.ErroAssuntoImagem, match="manifesto"):
        AI.buscar_parecido([{"eventoId": "e", "manifesto": str(tmp_path / "torto.json")}],
                            [str(referencia)], "Bolo", cache_dir=str(tmp_path / "cache"))


def test_sem_evento_nao_finge_busca_concluida(tmp_path):
    from brain import assunto_imagem as AI

    referencia = _jpg(tmp_path / "referencia.jpg")
    with pytest.raises(AI.ErroAssuntoImagem, match="evento"):
        AI.buscar_parecido([], [str(referencia)], "Bolo", cache_dir=str(tmp_path / "cache"))


def test_cache_de_resposta_corrompido_e_recalculado(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI
    from brain.visao import juiz_openrouter as juiz

    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []
    monkeypatch.setattr(juiz, "post_com_cache", lambda *args: (chamadas.append(args) or _resposta([.8] * 12)))
    comum = dict(modelo="m", versao="v", cache_dir=str(tmp_path / "cache"))
    evento = [{"eventoId": "e", "manifesto": str(manifesto)}]

    AI.buscar_parecido(evento, [str(referencia)], "Bolo", **comum)
    cache_resposta = next((tmp_path / "cache" / "respostas").glob("*.json"))
    cache_resposta.write_text("{}", encoding="utf-8")
    AI.buscar_parecido(evento, [str(referencia)], "Bolo", **comum)

    assert len(chamadas) == 2


def test_cache_de_quadro_corrompido_e_reposto_antes_do_envio(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI
    from brain.visao import juiz_openrouter as juiz

    manifesto, _ = _manifesto(tmp_path, "evento")
    referencia = _jpg(tmp_path / "referencia.jpg")
    chamadas = []
    monkeypatch.setattr(juiz, "post_com_cache", lambda *args: (chamadas.append(args) or _resposta([.8] * 12)))
    comum = dict(modelo="m", versao="v", cache_dir=str(tmp_path / "cache"))
    evento = [{"eventoId": "e", "manifesto": str(manifesto)}]

    AI.buscar_parecido(evento, [str(referencia)], "Bolo", **comum)
    quadro = next((tmp_path / "cache" / "quadros").glob("*.jpg"))
    quadro.write_bytes(b"quebrado")
    for resposta in (tmp_path / "cache" / "respostas").glob("*.json"):
        resposta.unlink()
    AI.buscar_parecido(evento, [str(referencia)], "Bolo", **comum)

    assert cv2.imread(str(quadro)) is not None


def test_sprite_referenciado_nao_pode_escapar_da_pasta_do_manifesto(tmp_path, monkeypatch):
    from brain import assunto_imagem as AI
    from brain.visao import juiz_openrouter as juiz

    manifesto, dados = _manifesto(tmp_path, "evento")
    _jpg(tmp_path / "fora.jpg")
    dados["takes"][0]["sprite"] = "../fora.jpg"
    manifesto.write_text(json.dumps(dados), encoding="utf-8")
    referencia = _jpg(tmp_path / "referencia.jpg")
    monkeypatch.setattr(juiz, "post_com_cache", lambda *_: pytest.fail("nao deveria chamar a rede"))

    with pytest.raises(AI.ErroAssuntoImagem, match="sprite"):
        AI.buscar_parecido([{"eventoId": "e", "manifesto": str(manifesto)}], [str(referencia)],
                            "Bolo", cache_dir=str(tmp_path / "cache"))


def test_manifesto_e_limiares_hostis_falham_com_erro_do_dominio(tmp_path):
    from brain import assunto_imagem as AI

    manifesto, dados = _manifesto(tmp_path, "evento")
    dados["originais"] = "nao-e-mapa"
    manifesto.write_text(json.dumps(dados), encoding="utf-8")
    referencia = _jpg(tmp_path / "referencia.jpg")
    evento = [{"eventoId": "e", "manifesto": str(manifesto)}]
    with pytest.raises(AI.ErroAssuntoImagem, match="manifesto"):
        AI.buscar_parecido(evento, [str(referencia)], "Bolo", cache_dir=str(tmp_path / "cache"))

    manifesto, _ = _manifesto(tmp_path, "evento-2")
    evento = [{"eventoId": "e2", "manifesto": str(manifesto)}]
    with pytest.raises(AI.ErroAssuntoImagem, match="limiares"):
        AI.buscar_parecido(evento, [str(referencia)], "Bolo", cache_dir=str(tmp_path / "cache"),
                            limiares={"score_quadro": True})
    with pytest.raises(AI.ErroAssuntoImagem, match="limiares"):
        AI.buscar_parecido(evento, [str(referencia)], "Bolo", cache_dir=str(tmp_path / "cache"),
                            limiares={"campo_inventado": .5})
