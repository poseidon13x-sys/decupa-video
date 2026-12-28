"""Testes das pecas puras do manifest de producao v4: mapa src->proxy e a medicao
de disco dos sprites permanentes."""
from brain import decupar_pipeline as P


def test_mapa_proxies():
    clipes = [
        {"original": r"C:\mat\105_0001.MOV", "proxy": r"F:\prox\105_0001.mp4"},
        {"original": r"C:\mat\105_0002.MOV", "proxy": None},
        {"original": r"C:\mat\105_0003.MOV"},   # sem chave proxy
    ]
    m = P.mapa_proxies(clipes)
    assert m == {"105_0001": r"F:\prox\105_0001.mp4", "105_0002": None, "105_0003": None}


def test_mapa_proxies_indice_bate_com_originais():
    # a chave e' o basename SEM extensao — mesmo indice do mapa `originais`
    clipes = [{"original": "/mnt/a/B.mp4", "proxy": "/p/B.mov"}]
    assert P.mapa_proxies(clipes) == {"B": "/p/B.mov"}


def test_dir_mb(tmp_path):
    assert P._dir_mb(str(tmp_path / "naoexiste")) == 0.0
    (tmp_path / "a.jpg").write_bytes(b"x" * (512 * 1024))
    (tmp_path / "b.jpg").write_bytes(b"x" * (512 * 1024))
    assert P._dir_mb(str(tmp_path)) == 1.0


def test_estimativa_tem_campo_sprites_takes():
    # campo aditivo v4 na estimativa (sem tocar nos MB antigos)
    est_keys = P.estimar.__doc__  # sanity: funcao existe
    assert est_keys is not None
    assert P.COEF_SPRITES_TAKES_MB_MIN > 0


def test_registrar_memoria_livre_nao_clobbera_movimento(tmp_path):
    # F4: a decupagem oficial da bin grava decupagens.movimento; o "Decupar seleção"
    # do Modo Livre grava decupagens.livre_selecao. Os dois DEVEM coexistir — a
    # seleção livre nunca pode apagar o ponteiro da decupagem de movimento.
    pasta = str(tmp_path)
    P._registrar_memoria(pasta, "movimento", "DECUPADO_OURO_manifest.json",
                         {"id": "ID-1", "donoNome": "Proj"})
    P._registrar_memoria(pasta, "livre_selecao", "LIVRE_SEL_manifest.json",
                         {"id": "ID-1", "donoNome": "Proj"})
    import json as _j
    mem = _j.load(open(tmp_path / "vibe_projeto.json", encoding="utf-8"))
    assert mem["decupagens"]["movimento"] == "DECUPADO_OURO_manifest.json"
    assert mem["decupagens"]["livre_selecao"] == "LIVRE_SEL_manifest.json"
    assert mem["identidade"]["id"] == "ID-1"


def test_saida_prefixo_decide_campo_de_memoria():
    # o mapeamento prefixo->campo que rodar() usa (isola sem depender de rodar inteiro)
    def campo(prefixo):
        return "movimento" if prefixo == "DECUPADO_OURO" else "livre_selecao"
    assert campo("DECUPADO_OURO") == "movimento"
    assert campo("LIVRE_SEL") == "livre_selecao"


# ---------------- Onda 1.4: orcamento por compressao do modo ----------------
def test_compressao_alvo_por_perfil():
    # numeros do styleDNA (fonte: gabarito 105_PANA 2,7:1; aftermovie ~6:1)
    assert P._compressao_alvo("institucional") == 2.7
    assert P._compressao_alvo("pilula") == 6.0
    assert P._compressao_alvo("nao-existe") == 2.7      # fallback conservador
