import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
PROBE = ROOT / "helper-uxp" / "fonte"
INDEX = PROBE / "index.html"
PONTE = PROBE / "ponte-speedramp.js"
CEP_LIVRE = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"


SONDAS_FORA_DO_INDEX = (
    "s1.js",
    "s2.js",
    "s3.js",
    "s3-compat.js",
    "s4.js",
    "s5.js",
    "s5-extended.js",
    "s6.js",
    "burst-plan.js",
    "burst-product-gate.js",
    "burst-product-gate-ui.js",
    "main.js",
    "speed-ramp.js",
    "efeitos-nativos.js",
    "teste-python-embutido.js",
    "memoria-fs-probe.js",
    "identidade-projeto.js",
    "preparar-projeto-teste.js",
    "desfazer-e-parametros.js",
)

PROTOCOLO = (
    "speed_ramp_clone.trigger",
    "speed_ramp_clone_source_",
    "speed_ramp_clone_job_",
    "resultado_speed_ramp_clone_",
    "/decupa_video_bridge_v1",
)


def _protocol_literals(source: str) -> set[str]:
    """Extrai nomes do protocolo que aparecem dentro de literais JS."""
    found = set()
    for name in PROTOCOLO:
        token = name.lstrip("/")
        pattern = r'"([^"\r\n]*' + re.escape(token) + r'[^"\r\n]*)"'
        if re.search(pattern, source):
            found.add(token)
    return found


def test_helper_index_carrega_so_a_ponte_speedramp():
    html = INDEX.read_text(encoding="utf-8")
    scripts = re.findall(r'<script\b[^>]*\bsrc=["\']([^"\']+)["\']', html, re.IGNORECASE)

    assert scripts == ["ponte-speedramp.js"], "o helper deve carregar somente a ponte do speed ramp"
    assert html.count('<script src="ponte-speedramp.js"></script>') == 1, "a ponte deve ser carregada uma vez"


def test_helper_index_nao_carrega_arquivos_de_sonda():
    html = INDEX.read_text(encoding="utf-8")

    for arquivo in SONDAS_FORA_DO_INDEX:
        assert arquivo not in html, f"a sonda {arquivo} deve ficar fora do index"
    assert re.search(r"sonda[^\s<>\"']*\.js", html, re.IGNORECASE) is None, "nenhuma sonda deve ser referenciada"


def test_ponte_mantem_os_nomes_do_protocolo_speedramp():
    source = PONTE.read_text(encoding="utf-8")

    for name in PROTOCOLO:
        assert name in source, f"o protocolo perdeu o nome {name}"


def test_ponte_e_cep_usam_os_mesmos_literais_do_protocolo():
    ponte = PONTE.read_text(encoding="utf-8")
    cep = CEP_LIVRE.read_text(encoding="utf-8")
    ponte_protocol = _protocol_literals(ponte)
    cep_protocol = _protocol_literals(cep)
    esperado = {name.lstrip("/") for name in PROTOCOLO}

    assert cep_protocol == esperado, "o CEP mudou os literais do protocolo speed ramp"
    assert ponte_protocol == cep_protocol, "a ponte e o CEP precisam usar os mesmos literais"


def test_ponte_nova_nao_disputa_a_pasta_temporaria_do_helper_vibe():
    ponte = PONTE.read_text(encoding="utf-8")
    cep = CEP_LIVRE.read_text(encoding="utf-8")

    assert '"vibe_s1"' not in ponte
    assert '"vibe_s1"' not in cep


def test_ponte_faz_polling_e_impede_dois_clones_ao_mesmo_tempo():
    source = PONTE.read_text(encoding="utf-8")

    assert "let cloneOcupado = false" in source, "a ponte precisa da trava de clone"
    assert "async function verificarTriggerClone()" in source, "a funcao de verificacao precisa existir"
    assert "setInterval(verificarTriggerClone" in source, "a ponte precisa continuar verificando o gatilho"


def test_ponte_mac_anuncia_speed_ramp_e_transicao_sem_reabrir_decupagem():
    """O Mac mantém a transição atômica no helper; a decupagem antiga não volta."""
    source = PONTE.read_text(encoding="utf-8")

    assert (
        'const HELPER_CAPABILITIES = ["speed_ramp_clone_v1", "transicao_commit_v1"];'
        in source
    )
    for protocolo in (
        "transicao_commit_v1",
        "transicao_commit.trigger",
        "VIBETransicaoTransaction",
        "verificarTriggerTransicao",
    ):
        assert protocolo in source, f"o helper Mac perdeu a rota {protocolo}"

    for protocolo in (
        "decupsel_commit_v1",
        "decupsel_commit.trigger",
    ):
        assert protocolo not in source, f"o helper reabriu a rota aposentada {protocolo}"

    for handler in (
        "VIBEDecupSelTransaction",
        "VIBEDecupSelCommit",
        "verificarTriggerDecup",
    ):
        assert handler not in source, f"o helper reabriu a rota aposentada {handler}"
