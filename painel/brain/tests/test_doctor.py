"""`vibe doctor` — conferência da instalação.

O que estes testes garantem, em português: o diagnóstico JULGA certo sem
depender desta máquina (a coleta é separada do julgamento), toda falha vem
com o que fazer, o valor de uma chave de IA NUNCA aparece em lugar nenhum,
e uma checagem que estoura vira "não consegui conferir" em vez de derrubar
o comando inteiro.
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__)))))

from brain import doctor  # noqa: E402


# chave FALSA, só pra provar que ela não vaza. Não serve pra nada.
CHAVE_FALSA = "sk-or-" "v1-3f9c0b7a2d1e4f5a6b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a"


def _por_nome(itens, pedaco):
    achados = [i for i in itens if pedaco.lower() in i["nome"].lower()]
    assert achados, "nenhum item com %r em %r" % (
        pedaco, [i["nome"] for i in itens])
    return achados[0]


# ---------------------------------------------------------------- Python

def test_python_velho_e_bloqueador_com_saida():
    it = doctor.julgar_python({"versao": "3.9.13", "executavel": "C:/py39.exe"})
    assert it["estado"] == doctor.ERRO
    assert "3.9.13" in it["achado"]
    assert it["saida"], "erro sem o que fazer é o que o doctor veio eliminar"
    assert "3.12" in it["saida"]


def test_python_certo_passa():
    it = doctor.julgar_python({"versao": "3.12.7", "executavel": "C:/py312.exe"})
    assert it["estado"] == doctor.OK


# ---------------------------------------------------------------- pacotes

def test_pacote_faltando_trava_e_manda_o_comando():
    it = doctor.julgar_pacotes({
        "cv2": {"ok": False, "erro": "No module named 'cv2'"},
        "numpy": {"ok": True, "versao": "1.26.4"},
        "scenedetect": {"ok": True, "versao": "0.6.4"},
    })
    assert it["estado"] == doctor.ERRO
    assert "opencv-python" in it["achado"]
    assert "pip install" in it["saida"]
    assert "requirements.txt" in it["saida"]


def test_pacotes_conferidos_cobrem_o_requirements_de_verdade():
    """Guarda contra desvio: se alguém puser um pacote novo no
    brain/requirements.txt, o doctor tem que passar a conferir."""
    raiz = os.path.dirname(os.path.dirname(os.path.dirname(
        os.path.abspath(__file__))))
    req = os.path.join(raiz, "brain", "requirements.txt")
    with open(req, encoding="utf-8") as f:
        linhas = [l.strip() for l in f if l.strip() and not l.startswith("#")]
    nomes = set()
    for l in linhas:
        n = l.split(">=")[0].split("==")[0].split("[")[0].strip().lower()
        if n != "pytest":          # pytest é só pra rodar testes, não pro editor
            nomes.add(n)
    conferidos = set(p for _mod, p in doctor.PACOTES)
    assert nomes <= conferidos, "faltou conferir: %s" % sorted(nomes - conferidos)


# ---------------------------------------------------------------- ffmpeg

def test_ffmpeg_ausente_trava_e_diz_onde_baixar():
    it = doctor.julgar_programa("ffmpeg", {"achado": False})
    assert it["estado"] == doctor.ERRO
    assert it["saida"]
    assert "ffmpeg" in it["saida"].lower()


def test_ffmpeg_presente_mostra_a_versao():
    it = doctor.julgar_programa("ffmpeg", {
        "achado": True, "versao": "8.1-full_build", "caminho": "C:/ff/ffmpeg.exe"})
    assert it["estado"] == doctor.OK
    assert "8.1" in it["achado"]


# ---------------------------------------------------------------- chaves

def _fatos_chaves(**por_nome):
    """Monta os FATOS das chaves (nunca contêm valor: só presença/tamanho/formato)."""
    chaves = {}
    for c in doctor.CHAVES:
        chaves[c["env"]] = por_nome.get(
            c["env"], {"presente": False, "tamanho": 0, "prefixo_ok": None})
    return {"existe": True, "caminho": "C:/proj/.env", "chaves": chaves}


def test_chave_de_ia_faltando_e_so_aviso():
    itens = doctor.julgar_chaves(_fatos_chaves())
    it = _por_nome(itens, "OpenRouter")
    assert it["estado"] == doctor.AVISO
    assert it["saida"]


def test_chave_opcional_faltando_e_so_aviso():
    itens = doctor.julgar_chaves(_fatos_chaves(
        OPENROUTER_API_KEY={"presente": True, "tamanho": 73, "prefixo_ok": True}))
    assert _por_nome(itens, "OpenRouter (geração").get("estado") == doctor.AVISO
    assert _por_nome(itens, "HuggingFace")["estado"] == doctor.AVISO
    assert _por_nome(itens, "ElevenLabs")["estado"] == doctor.AVISO
    assert doctor.codigo_saida(itens) == 0, "opcional não pode travar nada"


def test_chave_com_formato_errado_avisa_mas_nao_trava():
    itens = doctor.julgar_chaves(_fatos_chaves(
        OPENROUTER_API_KEY={"presente": True, "tamanho": 20, "prefixo_ok": False}))
    it = _por_nome(itens, "Chave OpenRouter")
    assert it["estado"] == doctor.AVISO
    assert "sk-or-" in it["saida"]
    assert doctor.codigo_saida(itens) == 0


def test_env_inexistente_e_aviso_e_ensina_a_criar():
    itens = doctor.julgar_chaves({"existe": False, "caminho": "C:/proj/.env",
                                  "chaves": {}})
    it = _por_nome(itens, ".env")
    assert it["estado"] == doctor.AVISO
    assert ".env.exemplo" in it["saida"]


def test_ler_env_nao_carrega_o_valor_da_chave(tmp_path):
    env = tmp_path / ".env"
    env.write_text("OPENROUTER_API_KEY=%s\nHF_TOKEN=\n" % CHAVE_FALSA,
                   encoding="utf-8")
    fatos = doctor.ler_env(str(env))
    assert CHAVE_FALSA not in repr(fatos), "o valor da chave entrou nos fatos"
    assert fatos["chaves"]["OPENROUTER_API_KEY"]["presente"] is True
    assert fatos["chaves"]["OPENROUTER_API_KEY"]["prefixo_ok"] is True
    assert fatos["chaves"]["OPENROUTER_API_KEY"]["tamanho"] == len(CHAVE_FALSA)
    assert fatos["chaves"]["HF_TOKEN"]["presente"] is False


def test_o_valor_da_chave_nunca_aparece_na_saida(tmp_path):
    """A prova que importa: chave falsa no .env, relatório inteiro montado e
    formatado — o texto não pode conter o valor, nem um pedaço dele."""
    env = tmp_path / ".env"
    env.write_text("OPENROUTER_API_KEY=%s\nELEVENLABS_API_KEY=%s\n"
                   % (CHAVE_FALSA, CHAVE_FALSA), encoding="utf-8")
    itens = doctor.julgar_chaves(doctor.ler_env(str(env)))
    texto = doctor.formatar(itens, "teste")
    assert CHAVE_FALSA not in texto
    assert CHAVE_FALSA[6:26] not in texto, "vazou um pedaço do meio da chave"
    assert "v1-3f9c0b7a" not in texto


# ---------------------------------------------------------------- painel

def test_project_root_divergente_e_destacado(tmp_path):
    outra = tmp_path / "outra-pasta"
    outra.mkdir()
    aqui = tmp_path / "aqui"
    aqui.mkdir()
    itens = doctor.julgar_painel({
        "pasta": "C:/CEP/com.exemplo.antigo", "existe": True,
        "project_root": str(outra), "project_root_existe": True,
        "raiz_atual": str(aqui), "erro_config": None})
    it = _por_nome(itens, "pasta de trabalho")
    assert it["estado"] == doctor.AVISO
    assert str(outra) in it["achado"]
    assert it["saida"], "divergência sem o que fazer não ajuda ninguém"


def test_project_root_inexistente_trava():
    itens = doctor.julgar_painel({
        "pasta": "C:/CEP/com.exemplo.antigo", "existe": True,
        "project_root": "C:/pasta/que/sumiu", "project_root_existe": False,
        "raiz_atual": "C:/proj", "erro_config": None})
    it = _por_nome(itens, "pasta de trabalho")
    assert it["estado"] == doctor.ERRO
    assert "C:/pasta/que/sumiu" in it["achado"]


def test_painel_nao_instalado_trava():
    itens = doctor.julgar_painel({
        "pasta": "C:/CEP/com.exemplo.antigo", "existe": False,
        "project_root": None, "project_root_existe": False,
        "raiz_atual": "C:/proj", "erro_config": None})
    it = _por_nome(itens, "painel")
    assert it["estado"] == doctor.ERRO
    assert "instalador" in it["saida"].lower() or "INSTALAR" in it["saida"]


# ---------------------------------------------------------------- CEP

def test_playerdebugmode_desligado_trava():
    it = doctor.julgar_debug_mode({"suportado": True, "ligadas": [], "vistas": ["CSXS.11"]})
    assert it["estado"] == doctor.ERRO
    assert "reg add" in it["saida"]


def test_playerdebugmode_ligado_passa():
    it = doctor.julgar_debug_mode({"suportado": True, "ligadas": ["CSXS.11", "CSXS.12"],
                                   "vistas": ["CSXS.11", "CSXS.12"]})
    assert it["estado"] == doctor.OK


def test_muitas_versoes_do_csxs_viram_uma_faixa_curta():
    """18 chaves de registro numa linha só é parede de texto — vira faixa."""
    todas = ["CSXS.%d" % n for n in range(5, 23)]
    it = doctor.julgar_debug_mode({"suportado": True, "ligadas": todas,
                                   "vistas": todas})
    assert it["estado"] == doctor.OK
    assert "CSXS.5" in it["achado"] and "CSXS.22" in it["achado"]
    assert "CSXS.13" not in it["achado"]
    assert len(it["achado"]) < 60


def test_fora_do_windows_nao_finge_que_conferiu():
    it = doctor.julgar_debug_mode({"suportado": False, "ligadas": [], "vistas": []})
    assert it["estado"] == doctor.INCERTO
    assert doctor.codigo_saida([it]) == 0


def test_debug_ausente_e_aviso_nao_bloqueador():
    it = doctor.julgar_debug({"existe": False, "portas": []})
    assert it["estado"] == doctor.AVISO
    it2 = doctor.julgar_debug({"existe": True, "portas": ["8098"]})
    assert it2["estado"] == doctor.OK
    assert "8098" in it2["achado"]


# ---------------------------------------------------------------- e8









# ---------------------------------------- nunca quebra / código de saída

def test_checagem_que_estoura_vira_item_incerto():
    def explode():
        raise RuntimeError("disco sumiu")
    itens = doctor._seguro("Teste", explode)
    assert len(itens) == 1
    assert itens[0]["estado"] == doctor.INCERTO
    assert "disco sumiu" in itens[0]["achado"]


def test_relatorio_sobrevive_a_todas_as_checagens_estourando(tmp_path):
    def explode(_raiz):
        raise OSError("disco sumiu")
    checagens = [(nome, explode) for nome, _fn in doctor.CHECAGENS]
    itens = doctor.coletar(str(tmp_path), checagens=checagens)
    assert itens, "sem itens não há diagnóstico"
    assert len(itens) == len(doctor.CHECAGENS)
    assert all(i["estado"] == doctor.INCERTO for i in itens)
    assert doctor.codigo_saida(itens) == 0
    assert doctor.formatar(itens, str(tmp_path))


def test_codigo_de_saida_1_quando_ha_bloqueador():
    itens = [doctor.item("a", doctor.OK, "x"),
             doctor.item("b", doctor.ERRO, "y", "faça z")]
    assert doctor.codigo_saida(itens) == 1


def test_codigo_de_saida_0_sem_bloqueador():
    itens = [doctor.item("a", doctor.OK, "x"),
             doctor.item("b", doctor.AVISO, "y", "opcional"),
             doctor.item("c", doctor.INCERTO, "z")]
    assert doctor.codigo_saida(itens) == 0


# ---------------------------------------------------------------- formato

def test_saida_e_leiga_sem_emoji_e_com_resumo():
    itens = [doctor.item("ffmpeg", doctor.ERRO, "não encontrado", "instale o ffmpeg"),
             doctor.item("Python", doctor.OK, "3.12.7"),
             doctor.item("HuggingFace", doctor.AVISO, "vazia", "opcional"),
             doctor.item("e8", doctor.INCERTO, "sem backup por perto")]
    txt = doctor.formatar(itens, "C:/proj")
    assert "[x]" in txt and "[ok]" in txt and "[!]" in txt and "[?]" in txt
    assert "o que fazer" in txt.lower()
    assert "instale o ffmpeg" in txt
    for ch in txt:
        c = ord(ch)
        proibido = (0x2190 <= c <= 0x2BFF) or (0x1F000 <= c <= 0x1FAFF) or c == 0xFE0F
        assert not proibido, "emoji/símbolo proibido na saída: %r" % ch
    assert "1 " in txt and "trava" in txt.lower()


def test_coleta_de_verdade_nao_levanta_e_devolve_itens():
    """Roda a coleta real desta máquina: pode acusar problema, mas não quebra."""
    itens = doctor.coletar()
    assert isinstance(itens, list) and len(itens) >= 8
    for i in itens:
        assert i["estado"] in (doctor.OK, doctor.AVISO, doctor.ERRO, doctor.INCERTO)
        if i["estado"] in (doctor.ERRO, doctor.AVISO):
            assert i["saida"], "item %r em falha sem o que fazer" % i["nome"]
    assert doctor.formatar(itens, "x")


def test_terminal_que_nao_aguenta_acento_ainda_ve_o_diagnostico(monkeypatch, capsys):
    """Terminal antigo (cp437) não pode virar traceback: cai pra sem acento."""
    class TerminalAntigo(object):
        def __init__(self):
            self.escrito = []

        def write(self, s):
            s.encode("cp437")     # levanta UnicodeEncodeError no acento
            self.escrito.append(s)
            return len(s)

        def flush(self):
            pass

    fake = TerminalAntigo()
    monkeypatch.setattr(sys, "stdout", fake)
    doctor.imprimir("conferência da instalação — não travou")
    texto = "".join(fake.escrito)
    assert "conferencia da instalacao" in texto
    assert "nao travou" in texto


def test_main_devolve_codigo_e_imprime(capsys):
    codigo = doctor.main([])
    saida = capsys.readouterr().out
    assert codigo in (0, 1)
    assert "conferência da instalação" in saida.lower() or "instalação" in saida.lower()


@pytest.mark.parametrize("chave", [c["env"] for c in doctor.CHAVES])
def test_lista_de_chaves_bate_com_o_painel(chave):
    """A lista canônica mora em extension-vibe/js/v4/ajustes.js — o doctor
    não pode inventar chave nem esquecer nenhuma."""
    raiz = os.path.dirname(os.path.dirname(os.path.dirname(
        os.path.abspath(__file__))))
    with open(os.path.join(raiz, "extension-vibe", "js", "v4", "ajustes.js"),
              encoding="utf-8") as f:
        js = f.read()
    assert 'env: "%s"' % chave in js
