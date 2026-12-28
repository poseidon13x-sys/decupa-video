# -*- coding: utf-8 -*-
"""Proxies GRAVADOS PELA CÂMERA — detecção e casamento (fatia F4.2).

Evidência negativa que justifica o motor novo: SPEC-PRODUZIR §6.3 — hoje
nada no repo detecta proxy de câmera. O `listar.py` trata `*_Proxy.mp4` do
cartão como mídia normal DE PROPÓSITO (e há teste vivo defendendo isso:
`test_listar_origem_filtra_nao_video_mas_preserva_lote_nomeado_proxy`), então
este módulo NÃO muda a listagem: ele só CLASSIFICA a listagem que já existe.

Regra de ouro destes testes: padrão conservador. Na dúvida o arquivo continua
sendo mídia normal — casar errado anexa a imagem ERRADA no original, que é o
defeito que `ponte.js:paresDeProxy` já aprendeu a evitar.
"""
import json
import subprocess
import sys
from pathlib import Path

from brain.ingest import listar, proxies_camera

RAIZ = Path(__file__).resolve().parents[2]


def _listar(pasta):
    return listar.listar_origem(str(pasta))


def _nomes(caminhos):
    return sorted(Path(c).name for c in caminhos)


# ------------------------------------------------------------------ cartão Sony
def test_cartao_sony_com_sub_e_proxy_casa_os_dois_padroes(tmp_path):
    """Os dois jeitos que a câmera entrega: a pasta SUB do XAVC (C0001S03.MP4)
    e o sufixo _Proxy ao lado do original."""
    clip = tmp_path / "PRIVATE" / "M4ROOT" / "CLIP"
    sub = tmp_path / "PRIVATE" / "M4ROOT" / "SUB"
    clip.mkdir(parents=True)
    sub.mkdir(parents=True)
    (clip / "C0001.MP4").write_bytes(b"original 1")
    (clip / "C0002.MP4").write_bytes(b"original 2")
    (sub / "C0001S03.MP4").write_bytes(b"px1")
    (sub / "C0002S03.MP4").write_bytes(b"px2")
    dcim = tmp_path / "DCIM"
    dcim.mkdir()
    (dcim / "A001.MP4").write_bytes(b"original 3")
    (dcim / "A001_Proxy.MP4").write_bytes(b"px3")

    r = proxies_camera.separar(_listar(tmp_path))

    pares = {Path(p["original"]).name: Path(p["proxy"]).name for p in r["pares"]}
    assert pares == {"C0001.MP4": "C0001S03.MP4",
                     "C0002.MP4": "C0002S03.MP4",
                     "A001.MP4": "A001_Proxy.MP4"}
    assert all(p["via"] == "camera" for p in r["pares"])
    assert r["sem_par"] == []
    # o proxy da câmera sai do pool de originais: ele não é material pra decupar
    assert _nomes(r["originais"]) == ["A001.MP4", "C0001.MP4", "C0002.MP4"]
    assert _nomes(r["proxies"]) == ["A001_Proxy.MP4", "C0001S03.MP4", "C0002S03.MP4"]
    assert r["camera"] == 3


def test_pasta_sem_proxies_nao_inventa_par(tmp_path):
    for nome in ("A001.MP4", "A002.MP4", "B_ROLL_017.MOV"):
        (tmp_path / nome).write_bytes(b"x")
    r = proxies_camera.separar(_listar(tmp_path))
    assert r["pares"] == []
    assert r["proxies"] == []
    assert _nomes(r["sem_par"]) == ["A001.MP4", "A002.MP4", "B_ROLL_017.MOV"]
    assert r["camera"] == 0


def test_nome_ambiguo_nao_casa(tmp_path):
    """Dois originais com o mesmo nome-base e um proxy só: anexar seria chutar
    em qual dos dois a imagem entra. Ambíguo fica sem par, por escrito."""
    (tmp_path / "C0001.MP4").write_bytes(b"a")
    (tmp_path / "C0001.MOV").write_bytes(b"b")
    (tmp_path / "C0001_Proxy.mp4").write_bytes(b"px")
    r = proxies_camera.separar(_listar(tmp_path))
    assert r["pares"] == []
    assert _nomes(r["sem_par"]) == ["C0001.MOV", "C0001.MP4"]
    # o candidato ambíguo também não vira "original" novo pra decupar
    assert _nomes(r["proxies"]) == ["C0001_Proxy.mp4"]


def test_dois_candidatos_para_o_mesmo_original_nao_casam(tmp_path):
    (tmp_path / "A001.MP4").write_bytes(b"a")
    (tmp_path / "A001_Proxy.mov").write_bytes(b"px1")
    (tmp_path / "A001_Proxy_1.mov").write_bytes(b"px2")
    r = proxies_camera.separar(_listar(tmp_path))
    assert r["pares"] == []
    assert _nomes(r["sem_par"]) == ["A001.MP4"]


def test_proxy_sem_original_continua_sendo_midia_normal(tmp_path):
    """Cartão-B inteiro composto de *_Proxy.mp4 (o caso real que fez o
    listar.py parar de descartá-los): sem o original, o arquivo é o material."""
    (tmp_path / "P1054501_Proxy.mov").write_bytes(b"x")
    (tmp_path / "P1054502_Proxy.mov").write_bytes(b"y")
    r = proxies_camera.separar(_listar(tmp_path))
    assert r["pares"] == []
    assert r["proxies"] == []
    assert _nomes(r["sem_par"]) == ["P1054501_Proxy.mov", "P1054502_Proxy.mov"]


def test_pasta_sub_solta_nao_casa_com_original_de_outro_ponto_da_arvore(tmp_path):
    """Repro do revisor: uma pasta chamada `sub` em qualquer lugar, com um
    arquivo terminado em S0N, casava por NOME contra um original de outro ramo
    — e o degrau 1 anexa sozinho. Casar errado é pior que não casar: sem a
    estrutura do cartão (a irmã CLIP), o arquivo é material comum."""
    (tmp_path / "A001.mp4").write_bytes(b"original de verdade")
    (tmp_path / "sub").mkdir()
    (tmp_path / "sub" / "A001S01.mp4").write_bytes(b"intruso")
    r = proxies_camera.separar(_listar(tmp_path))
    assert r["pares"] == []
    assert r["camera"] == 0
    assert r["proxies"] == []
    assert _nomes(r["sem_par"]) == ["A001.mp4", "A001S01.mp4"]


def test_sony_casa_quando_a_estrutura_do_cartao_confere(tmp_path):
    cartao = tmp_path / "CARTAO"
    (cartao / "CLIP").mkdir(parents=True)
    (cartao / "SUB").mkdir(parents=True)
    (cartao / "CLIP" / "A001.mp4").write_bytes(b"o")
    (cartao / "SUB" / "A001S01.mp4").write_bytes(b"p")
    r = proxies_camera.separar(_listar(tmp_path))
    assert len(r["pares"]) == 1
    assert r["pares"][0]["via"] == "camera"
    assert Path(r["pares"][0]["original"]).parent.name == "CLIP"
    assert Path(r["pares"][0]["proxy"]).parent.name == "SUB"
    assert r["sem_par"] == []


def test_sub_sem_clip_irma_nao_casa(tmp_path):
    cartao = tmp_path / "CARTAO"
    (cartao / "SUB").mkdir(parents=True)
    (cartao / "A001.mp4").write_bytes(b"o")      # original fora da CLIP
    (cartao / "SUB" / "A001S01.mp4").write_bytes(b"p")
    r = proxies_camera.separar(_listar(tmp_path))
    assert r["pares"] == []
    assert _nomes(r["sem_par"]) == ["A001.mp4", "A001S01.mp4"]


def test_sub_so_conta_dentro_da_pasta_sub_com_o_sufixo_da_camera(tmp_path):
    """Fora da pasta SUB, `C0003S03.MP4` é só um arquivo com nome parecido —
    heurística exótica anexaria a imagem errada."""
    (tmp_path / "C0003.MP4").write_bytes(b"a")
    (tmp_path / "C0003S03.MP4").write_bytes(b"b")
    r = proxies_camera.separar(_listar(tmp_path))
    assert r["pares"] == []
    assert _nomes(r["sem_par"]) == ["C0003.MP4", "C0003S03.MP4"]


# ------------------------------------------------------ degrau 2: pasta apontada
def test_pasta_apontada_casa_por_nome_base_e_lista_quem_ficou_sem(tmp_path):
    material = tmp_path / "material"
    proxies = tmp_path / "proxies_extra"
    material.mkdir()
    proxies.mkdir()
    (material / "A001.MP4").write_bytes(b"a")
    (material / "A002.MP4").write_bytes(b"b")
    (material / "GOPRO_2.MP4").write_bytes(b"c")
    (proxies / "A001.mov").write_bytes(b"pa")
    (proxies / "A002_Proxy.mp4").write_bytes(b"pb")

    r = proxies_camera.separar(_listar(material), _listar(proxies))
    pares = {Path(p["original"]).name: Path(p["proxy"]).name for p in r["pares"]}
    assert pares == {"A001.MP4": "A001.mov", "A002.MP4": "A002_Proxy.mp4"}
    assert all(p["via"] == "pasta" for p in r["pares"])
    assert _nomes(r["sem_par"]) == ["GOPRO_2.MP4"]
    assert r["camera"] == 0, "proxy de outra pasta não é proxy da câmera"


def test_pasta_apontada_com_dois_candidatos_iguais_nao_casa(tmp_path):
    material = tmp_path / "material"
    proxies = tmp_path / "px"
    material.mkdir()
    (proxies / "um").mkdir(parents=True)
    (proxies / "dois").mkdir(parents=True)
    (material / "A001.MP4").write_bytes(b"a")
    (proxies / "um" / "A001.mov").write_bytes(b"p1")
    (proxies / "dois" / "A001.mp4").write_bytes(b"p2")
    r = proxies_camera.separar(_listar(material), _listar(proxies))
    assert r["pares"] == []
    assert _nomes(r["sem_par"]) == ["A001.MP4"]


# ------------------------------------------------- proxies que o DECUPA gerou
def test_cobertura_enxerga_o_proxy_que_o_proprio_decupa_gerou(tmp_path):
    """`Proxies/<base>_Proxy.mov` é a convenção do nosso gerador
    (manifesto.caminho_proxy_de) e a pasta é ignorada pelo listar_origem — a
    cobertura precisa olhar o disco pra não pedir de novo o que já existe."""
    (tmp_path / "A001.MP4").write_bytes(b"a")
    (tmp_path / "A002.MP4").write_bytes(b"b")
    (tmp_path / "Proxies").mkdir()
    (tmp_path / "Proxies" / "A001_Proxy.mov").write_bytes(b"px")

    r = proxies_camera.cobertura(str(tmp_path))
    pares = {Path(p["original"]).name: p["via"] for p in r["pares"]}
    assert pares == {"A001.MP4": "decupa"}
    assert _nomes(r["sem_par"]) == ["A002.MP4"]


# ------------------------------------------------------------------ CLI
def test_cli_da_corrente_devolve_json_para_o_painel(tmp_path):
    (tmp_path / "A001.MP4").write_bytes(b"a")
    (tmp_path / "A001_Proxy.MP4").write_bytes(b"p")
    out = subprocess.run(
        [sys.executable, str(RAIZ / "brain" / "corrente.py"),
         "--proxies-camera", str(tmp_path)],
        capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert out.returncode == 0, out.stderr
    dados = json.loads(out.stdout)
    assert len(dados["pares"]) == 1
    assert dados["pares"][0]["via"] == "camera"
    assert dados["camera"] == 1


def test_proxy_de_zero_bytes_nao_conta_como_cobertura(tmp_path):
    """B1 (BUGS-MAC): geração interrompida deixa `<base>_Proxy.mov` vazio. Se
    ele contasse, o painel diria «já tem proxy» sobre um arquivo que o Premiere
    não consegue abrir — e o original nunca mais entraria na fila de geração."""
    (tmp_path / "A001.MP4").write_bytes(b"a")
    (tmp_path / "Proxies").mkdir()
    (tmp_path / "Proxies" / "A001_Proxy.mov").write_bytes(b"")

    r = proxies_camera.cobertura(str(tmp_path))
    assert r["pares"] == []
    assert _nomes(r["sem_par"]) == ["A001.MP4"]


# ------------------------------------------------- wp9: resolvedor único de par
# Caso real do dono (26/08): `FALA RAFA\P1053885.MOV` com a pasta irmã chamada
# `Proxy\` (singular) e `P1053885_Proxy.mov` dentro — o ingest devolvia
# proxy None e o plugin regenerava. O mesmo vale pro `.mp4` do Media Encoder
# e pras variantes `_proxies`/`proxies`/`PROXY`.
def test_resolvedor_acha_proxy_mp4_na_pasta_proxies(tmp_path):
    (tmp_path / "A001.MP4").write_bytes(b"a")
    (tmp_path / "Proxies").mkdir()
    (tmp_path / "Proxies" / "A001_Proxy.mp4").write_bytes(b"px")
    achado = proxies_camera.resolver_proxy_de(str(tmp_path / "A001.MP4"))
    assert achado and Path(achado).name == "A001_Proxy.mp4"
    r = proxies_camera.cobertura(str(tmp_path))
    assert [Path(p["proxy"]).name for p in r["pares"]] == ["A001_Proxy.mp4"]
    assert r["sem_par"] == []


def test_resolvedor_aceita_pasta_proxy_no_singular_caso_fala_rafa(tmp_path):
    (tmp_path / "P1053885.MOV").write_bytes(b"orig")
    (tmp_path / "Proxy").mkdir()
    (tmp_path / "Proxy" / "P1053885_Proxy.mov").write_bytes(b"px")
    achado = proxies_camera.resolver_proxy_de(str(tmp_path / "P1053885.MOV"))
    assert achado and Path(achado).parent.name == "Proxy"
    r = proxies_camera.cobertura(str(tmp_path))
    assert len(r["pares"]) == 1 and r["pares"][0]["via"] == "decupa"
    assert r["sem_par"] == []
    # o manifesto de pasta (fala/movimento headless) enxerga o mesmo par
    from brain.ingest import manifesto
    man = manifesto.gerar_manifest_pasta(
        [{"caminho": str(tmp_path / "P1053885.MOV"), "probe": {}}], str(tmp_path))
    assert man["clipes"][0]["proxy"] and man["clipes"][0]["proxy"].endswith("Proxy/P1053885_Proxy.mov")


def test_resolvedor_aceita_pasta_underscore_proxies_e_maiusculas(tmp_path):
    (tmp_path / "B001.MP4").write_bytes(b"b")
    (tmp_path / "_proxies").mkdir()
    (tmp_path / "_proxies" / "B001_Proxy.mov").write_bytes(b"px")
    (tmp_path / "C001.MP4").write_bytes(b"c")
    (tmp_path / "PROXY").mkdir()
    (tmp_path / "PROXY" / "C001_Proxy_1.mp4").write_bytes(b"px1")
    r = proxies_camera.cobertura(str(tmp_path))
    pares = {Path(p["original"]).name: Path(p["proxy"]).name for p in r["pares"]}
    assert pares == {"B001.MP4": "B001_Proxy.mov", "C001.MP4": "C001_Proxy_1.mp4"}
    assert r["sem_par"] == []


def test_pastas_de_proxy_nao_viram_material(tmp_path):
    """`_proxies`, `Proxy` e `PROXY` são pastas técnicas como `Proxies`: o que
    mora nelas nunca entra como vídeo do lote."""
    (tmp_path / "A001.MP4").write_bytes(b"a")
    for pasta in ("Proxies", "Proxy", "_proxies", "PROXY", "proxies"):
        (tmp_path / pasta).mkdir(exist_ok=True)   # Windows: Proxy == PROXY
        (tmp_path / pasta / ("X_" + pasta + ".mov")).write_bytes(b"p")
    nomes = [a["nome"] for a in listar.listar_origem(str(tmp_path))]
    assert nomes == ["A001.MP4"]


def test_resolvedor_nunca_devolve_o_proprio_original_nem_proxy_vazio(tmp_path):
    (tmp_path / "A001_Proxy.mov").write_bytes(b"eu sou o original com nome de proxy")
    assert proxies_camera.resolver_proxy_de(str(tmp_path / "A001_Proxy.mov")) is None
    (tmp_path / "Proxy").mkdir()
    (tmp_path / "A002.MP4").write_bytes(b"a")
    (tmp_path / "Proxy" / "A002_Proxy.mov").write_bytes(b"")
    assert proxies_camera.resolver_proxy_de(str(tmp_path / "A002.MP4")) is None


def test_gerar_candidatos_existentes_enxerga_a_pasta_proxy(tmp_path):
    """O motor de geração adota o que já existe antes de transcodificar; ele
    precisa olhar as mesmas pastas que o resolvedor."""
    from brain.proxies import gerar
    (tmp_path / "A001.MP4").write_bytes(b"a")
    (tmp_path / "Proxy").mkdir()
    (tmp_path / "Proxy" / "A001_Proxy.mp4").write_bytes(b"px")
    cands = gerar.candidatos_existentes(str(tmp_path / "A001.MP4"))
    assert [Path(c).name for c in cands] == ["A001_Proxy.mp4"]
