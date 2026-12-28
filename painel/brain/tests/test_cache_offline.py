# -*- coding: utf-8 -*-
"""Cinto de segurança do cache de IA offline (brain/cache_offline.py).

PORTADO NA FASE 8 (docs/mac/PLANO-DE-CORRECAO.md) de
legado-mac-funcional/brain/tests/test_cache_offline.py, sem uma vírgula de
mudança nas provas: o módulo `brain/cache_offline.py` é o mesmo, e o que a
reforma fez com ele foi APAGÁ-LO (causa provável do B2/B3 — ver
docs/mac/CORRECOES-OPENCODE.md, "Cache offline de IA — REMOVIDO na reforma").
A Fase 1c do plano restaura o módulo; este arquivo é a spec executável dele.

Enquanto `brain/cache_offline.py` não estiver de volta, o `importorskip` abaixo
PULA o arquivo inteiro em vez de derrubar a suíte na coleta.

O pacote offline traz os modelos em modelos/ (huggingface, torch, nltk_data),
mas nada no perfil da máquina-alvo aponta para lá. amarrar_cache() amarra as
variáveis de ambiente para o que veio embutido e recria os arquivos de
snapshot do cache HF a partir do LINKS.json — sempre fail-soft.
"""
import json
import os

import pytest

cache_offline = pytest.importorskip(
    "brain.cache_offline",
    reason="brain/cache_offline.py ainda não voltou (Fase 1c do "
           "PLANO-DE-CORRECAO / B2 em docs/mac/BUGS-MAC.md)",
)

VARS = ("HF_HOME", "HUGGINGFACE_HUB_CACHE", "TORCH_HOME", "NLTK_DATA")


@pytest.fixture(autouse=True)
def sem_fonte_local_explicita(monkeypatch):
    """DECUPA_MODELOS (fonte local explícita, correção B2 de 20/08) nunca vaza
    da máquina de quem roda a suíte para dentro das provas do legado."""
    monkeypatch.delenv(cache_offline.VAR_MODELOS, raising=False)


@pytest.fixture
def ambiente_limpo(monkeypatch):
    """Nenhuma das variáveis chega definida (perfil virgem da máquina-alvo)."""
    for var in VARS:
        monkeypatch.delenv(var, raising=False)


def _fabricar_pacote(raiz, com_hf=True, com_torch=True, com_nltk=True):
    """Monta o esqueleto de um pacote offline em raiz (tmp_path)."""
    modelos = raiz / "modelos"
    if com_hf:
        (modelos / "huggingface" / "hub").mkdir(parents=True)
    if com_torch:
        (modelos / "torch" / "hub").mkdir(parents=True)
    if com_nltk:
        (modelos / "nltk_data").mkdir(parents=True)
    return raiz


def _fabricar_hub(raiz):
    """Cache HF com 1 blob íntegro e LINKS.json apontando um snapshot ausente."""
    hf = raiz / "modelos" / "huggingface"
    hub = hf / "hub"
    blob = hub / "models--Org--modelo" / "blobs" / "abc123"
    blob.parent.mkdir(parents=True, exist_ok=True)
    blob.write_bytes(b"pesos do modelo")
    links = [{
        "link": "models--Org--modelo/snapshots/rev1/config.json",
        "blob": "models--Org--modelo/blobs/abc123",
    }]
    (hf / "LINKS.json").write_text(json.dumps(links), encoding="utf-8")
    return hub


def test_seta_as_quatro_variaveis_quando_as_pastas_existem(tmp_path, ambiente_limpo):
    raiz = _fabricar_pacote(tmp_path)
    res = cache_offline.amarrar_cache(raiz=str(raiz))
    hf = str(raiz / "modelos" / "huggingface")
    assert os.environ["HF_HOME"] == hf
    assert os.environ["HUGGINGFACE_HUB_CACHE"] == os.path.join(hf, "hub")
    assert os.environ["TORCH_HOME"] == str(raiz / "modelos" / "torch")
    assert os.environ["NLTK_DATA"] == str(raiz / "modelos" / "nltk_data")
    assert res["HF_HOME"] == hf
    assert res["HUGGINGFACE_HUB_CACHE"] == os.path.join(hf, "hub")
    assert res["TORCH_HOME"] == str(raiz / "modelos" / "torch")
    assert res["NLTK_DATA"] == str(raiz / "modelos" / "nltk_data")
    assert res["links_recriados"] == 0


def test_nao_sobrescreve_valor_ja_definido_pelo_usuario(tmp_path, monkeypatch):
    raiz = _fabricar_pacote(tmp_path)
    monkeypatch.setenv("HF_HOME", "/usuario/hf")
    monkeypatch.setenv("HUGGINGFACE_HUB_CACHE", "/usuario/hub")
    monkeypatch.setenv("TORCH_HOME", "/usuario/torch")
    res = cache_offline.amarrar_cache(raiz=str(raiz))
    assert os.environ["HF_HOME"] == "/usuario/hf"
    assert os.environ["HUGGINGFACE_HUB_CACHE"] == "/usuario/hub"
    assert os.environ["TORCH_HOME"] == "/usuario/torch"
    # nada foi amarrado por esta chamada
    assert res["HF_HOME"] is None
    assert res["HUGGINGFACE_HUB_CACHE"] is None
    assert res["TORCH_HOME"] is None


def test_nltk_data_acrescenta_ao_valor_existente_sem_duplicar(tmp_path, monkeypatch):
    raiz = _fabricar_pacote(tmp_path)
    embutido = str(raiz / "modelos" / "nltk_data")
    monkeypatch.setenv("NLTK_DATA", "/usuario/nltk")
    cache_offline.amarrar_cache(raiz=str(raiz))
    assert os.environ["NLTK_DATA"] == os.pathsep.join(["/usuario/nltk", embutido])
    # segunda chamada não duplica a pasta embutida na lista
    cache_offline.amarrar_cache(raiz=str(raiz))
    assert os.environ["NLTK_DATA"] == os.pathsep.join(["/usuario/nltk", embutido])


def test_recria_snapshot_faltante_com_hardlink_a_partir_do_links_json(
        tmp_path, ambiente_limpo):
    raiz = _fabricar_pacote(tmp_path)
    hub = _fabricar_hub(raiz)
    res = cache_offline.amarrar_cache(raiz=str(raiz))
    alvo = hub / "models--Org--modelo" / "snapshots" / "rev1" / "config.json"
    blob = hub / "models--Org--modelo" / "blobs" / "abc123"
    assert alvo.is_file()
    assert alvo.read_bytes() == b"pesos do modelo"
    assert os.path.samefile(alvo, blob)      # é o mesmo arquivo (hardlink)
    assert res["links_recriados"] == 1
    # idempotente: segunda chamada não recria nada
    res2 = cache_offline.amarrar_cache(raiz=str(raiz))
    assert res2["links_recriados"] == 0


def test_hardlink_falhando_avisa_no_stderr_e_nao_levanta(
        tmp_path, ambiente_limpo, monkeypatch, capsys):
    raiz = _fabricar_pacote(tmp_path)
    _fabricar_hub(raiz)

    def negar_hardlink(*args, **kwargs):
        raise OSError("sem permissão para criar hardlink")

    monkeypatch.setattr(os, "link", negar_hardlink)
    res = cache_offline.amarrar_cache(raiz=str(raiz))   # não pode levantar
    assert res["links_recriados"] == 0
    assert res["avisos"]
    err = capsys.readouterr().err
    assert "config.json" in err                          # diz qual arquivo falhou


def test_blob_faltante_avisa_e_segue(tmp_path, ambiente_limpo):
    raiz = _fabricar_pacote(tmp_path)
    hub = _fabricar_hub(raiz)
    os.remove(hub / "models--Org--modelo" / "blobs" / "abc123")
    res = cache_offline.amarrar_cache(raiz=str(raiz))   # não pode levantar
    assert res["links_recriados"] == 0
    assert res["avisos"]
    assert not (hub / "models--Org--modelo" / "snapshots" / "rev1" /
                "config.json").exists()


def test_links_json_quebrado_nao_levanta(tmp_path, ambiente_limpo):
    raiz = _fabricar_pacote(tmp_path)
    (raiz / "modelos" / "huggingface" / "LINKS.json").write_text(
        "{quebrado", encoding="utf-8")
    res = cache_offline.amarrar_cache(raiz=str(raiz))   # não pode levantar
    assert res["links_recriados"] == 0
    assert res["avisos"]


def test_fail_soft_quando_modelos_nao_existe(tmp_path, ambiente_limpo):
    res = cache_offline.amarrar_cache(raiz=str(tmp_path))
    for var in VARS:
        assert var not in os.environ
    assert res["links_recriados"] == 0
    assert res["HF_HOME"] is None
    assert res["TORCH_HOME"] is None
    assert res["NLTK_DATA"] is None


def test_fonte_local_explicita_vence_a_pasta_embutida(tmp_path, ambiente_limpo,
                                                      monkeypatch):
    """Correção Mac 2026-08-20 (B2): o kit de modelos do editor pode morar
    FORA da raiz do produto (na bancada: ~/Movies/DECUPA.VIDEO/modelos, 5,6 GB).
    Quem dispara o Python aponta DECUPA_MODELOS para lá e a fala roda offline
    sem duplicar os 5,6 GB dentro da instalação."""
    fora = _fabricar_pacote(tmp_path / "kit") / "modelos"
    raiz = tmp_path / "produto"
    (raiz / "brain").mkdir(parents=True)
    monkeypatch.setenv(cache_offline.VAR_MODELOS, str(fora))
    res = cache_offline.amarrar_cache(raiz=str(raiz))
    assert res["modelos"] == str(fora)
    assert os.environ["HF_HOME"] == str(fora / "huggingface")
    assert os.environ["TORCH_HOME"] == str(fora / "torch")


def test_fonte_local_explicita_invalida_cai_no_comportamento_legado(
        tmp_path, ambiente_limpo, monkeypatch):
    """Variável apontando para o vazio não pode cegar o cinto: volta a valer
    <raiz>/modelos, exatamente como no legado."""
    raiz = _fabricar_pacote(tmp_path)
    monkeypatch.setenv(cache_offline.VAR_MODELOS, str(tmp_path / "nao-existe"))
    res = cache_offline.amarrar_cache(raiz=str(raiz))
    assert res["modelos"] == str(raiz / "modelos")
    assert os.environ["TORCH_HOME"] == str(raiz / "modelos" / "torch")


def test_descobre_a_raiz_do_pacote_a_partir_do_proprio_arquivo(
        tmp_path, ambiente_limpo, monkeypatch):
    raiz = _fabricar_pacote(tmp_path)
    monkeypatch.setattr(cache_offline, "__file__",
                        str(raiz / "brain" / "cache_offline.py"))
    res = cache_offline.amarrar_cache()                 # sem raiz explícita
    assert os.path.normcase(res["raiz"]) == os.path.normcase(str(raiz))
    assert os.environ["TORCH_HOME"] == str(raiz / "modelos" / "torch")
