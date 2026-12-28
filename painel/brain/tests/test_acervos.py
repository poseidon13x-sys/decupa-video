import json
import os

import pytest

from brain import acervos


def test_slug_tira_acento_espaco_e_maiuscula():
    assert acervos.slug("Formatura Mônica") == "formatura-monica"
    assert acervos.slug("NOITE B2B") == "noite-b2b"
    assert acervos.slug("  cartão   3  ") == "cartao-3"


def test_slug_vazio_vira_fallback():
    assert acervos.slug("") == "acervo"
    assert acervos.slug("!!!") == "acervo"


def test_slug_tem_teto_de_60():
    """Nome gigante viraria caminho acima do MAX_PATH e a falha so apareceria no
    fim da decupagem, depois de horas de GPU."""
    assert len(acervos.slug("a" * 300)) == 60
    assert acervos.nome_arquivo("a" * 300, {}) == "ACERVO_" + "a" * 60 + "_manifest.json"


def test_nome_arquivo_novo():
    assert acervos.nome_arquivo("Formatura Mônica", {}) == "ACERVO_formatura-monica_manifest.json"


def test_nome_arquivo_reusa_o_mesmo_registro():
    mapa = {"Formatura Mônica": "ACERVO_formatura-monica_manifest.json"}
    assert acervos.nome_arquivo("Formatura Mônica", mapa) == "ACERVO_formatura-monica_manifest.json"


def test_slug_colidindo_entre_nomes_diferentes_ganha_sufixo():
    mapa = {"Formatura Mônica": "ACERVO_formatura-monica_manifest.json"}
    assert acervos.nome_arquivo("Formatura Monica!", mapa) == "ACERVO_formatura-monica_02_manifest.json"


def test_nome_arquivo_desvia_de_arquivo_ja_existente_no_disco(tmp_path):
    """Mapa perdido ou pasta copiada de outro projeto: aceitar um nome ja ocupado
    faria a decupagem seguinte sobrescrever o manifesto que existe."""
    (tmp_path / "ACERVO_festa_manifest.json").write_text("{}", encoding="utf-8")

    assert acervos.nome_arquivo("Festa", {}, pasta=str(tmp_path)) == "ACERVO_festa_02_manifest.json"
    # sem `pasta`, segue so o mapa (comportamento de antes)
    assert acervos.nome_arquivo("Festa", {}) == "ACERVO_festa_manifest.json"


def test_nome_de_exibicao_perde_espaco_nas_pontas(tmp_path):
    acervos.registrar(str(tmp_path), "  Casamento  ", str(tmp_path / "ACERVO_casamento_manifest.json"))
    acervos.registrar(str(tmp_path), "Casamento", str(tmp_path / "ACERVO_casamento_manifest.json"))

    assert list(acervos.ler_mapa(str(tmp_path))) == ["Casamento"]
    mapa = acervos.ler_mapa(str(tmp_path))
    assert acervos.nome_arquivo(" Casamento ", mapa) == "ACERVO_casamento_manifest.json"


def test_mapa_mora_na_raiz_e_decupagens_fica_so_com_strings(tmp_path):
    """decupagens e um namespace homogeneo: diretor.py e audio_acabamento.py
    normalizam ele em laco, e um dict ali viraria str(dict) tratado como caminho."""
    acervos.registrar(str(tmp_path), "A", str(tmp_path / "ACERVO_a_manifest.json"))

    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"] == {"A": "ACERVO_a_manifest.json"}
    assert "acervos" not in mem["decupagens"]
    assert all(isinstance(v, str) for v in mem["decupagens"].values())
    assert mem["decupagens"]["movimento"] == "ACERVO_a_manifest.json"


def test_migrar_registra_o_legado_sem_renomear_arquivo(tmp_path):
    mp = tmp_path / "vibe_projeto.json"
    mp.write_text(json.dumps({
        "versao": 1,
        "decupagens": {"movimento": "DECUPADO_OURO_manifest.json", "fala": "DECUPADO_FALA_manifest.json"},
    }), encoding="utf-8")

    assert acervos.migrar(str(tmp_path), nome_projeto="Formatura Mônica") is True

    mem = json.loads(mp.read_text(encoding="utf-8"))
    assert mem["acervos"] == {"Formatura Mônica": "DECUPADO_OURO_manifest.json"}
    assert "acervos" not in mem["decupagens"]
    assert mem["decupagens"]["movimento"] == "DECUPADO_OURO_manifest.json"
    assert mem["decupagens"]["fala"] == "DECUPADO_FALA_manifest.json"
    assert not os.path.exists(tmp_path / "ACERVO_formatura-monica_manifest.json")


def test_migrar_e_idempotente(tmp_path):
    mp = tmp_path / "vibe_projeto.json"
    mp.write_text(json.dumps({"decupagens": {"movimento": "DECUPADO_OURO_manifest.json"}}), encoding="utf-8")

    assert acervos.migrar(str(tmp_path), nome_projeto="X") is True
    antes = mp.read_text(encoding="utf-8")
    assert acervos.migrar(str(tmp_path), nome_projeto="X") is False
    assert mp.read_text(encoding="utf-8") == antes


def test_migrar_preserva_caminho_absoluto_fora_da_pasta(tmp_path):
    """Projeto antigo com o manifesto fora da pasta de trabalho: reduzir a basename
    ali cria ponteiro pendurado e o acervo migrado some da montagem, sem avisar."""
    fora = tmp_path / "outro"
    fora.mkdir()
    pasta = tmp_path / "trabalho"
    pasta.mkdir()
    alvo = str(fora / "DECUPADO_OURO_manifest.json")
    (fora / "DECUPADO_OURO_manifest.json").write_text("{}", encoding="utf-8")
    (pasta / "vibe_projeto.json").write_text(
        json.dumps({"decupagens": {"movimento": alvo}}), encoding="utf-8")

    assert acervos.migrar(str(pasta), nome_projeto="Antigo") is True

    mapa = acervos.ler_mapa(str(pasta))
    assert mapa == {"Antigo": alvo}
    assert acervos.resolver(["Antigo"], mapa, str(pasta)) == [os.path.normpath(alvo)]


def test_migrar_sem_movimento_nao_inventa_acervo(tmp_path):
    mp = tmp_path / "vibe_projeto.json"
    mp.write_text(json.dumps({"decupagens": {"fala": "DECUPADO_FALA_manifest.json"}}), encoding="utf-8")

    assert acervos.migrar(str(tmp_path), nome_projeto="X") is False
    assert "acervos" not in json.loads(mp.read_text(encoding="utf-8"))


def test_resolver_devolve_absolutos_na_ordem_pedida(tmp_path):
    for f in ("ACERVO_a_manifest.json", "ACERVO_b_manifest.json"):
        (tmp_path / f).write_text("{}", encoding="utf-8")
    mapa = {"A": "ACERVO_a_manifest.json", "B": "ACERVO_b_manifest.json"}

    out = acervos.resolver(["B", "A"], mapa, str(tmp_path))

    assert out == [os.path.normpath(str(tmp_path / "ACERVO_b_manifest.json")),
                   os.path.normpath(str(tmp_path / "ACERVO_a_manifest.json"))]


def test_resolver_pula_acervo_com_arquivo_sumido(tmp_path):
    (tmp_path / "ACERVO_a_manifest.json").write_text("{}", encoding="utf-8")
    mapa = {"A": "ACERVO_a_manifest.json", "Sumido": "ACERVO_sumido_manifest.json"}

    assert acervos.resolver(["A", "Sumido"], mapa, str(tmp_path)) == [
        os.path.normpath(str(tmp_path / "ACERVO_a_manifest.json"))]


def test_registrar_com_json_corrompido_recupera_do_bak(tmp_path):
    """O vibe_projeto.json guarda a memoria inteira do painel: se ele estiver
    ilegivel e o .bak estiver bom, registrar NAO pode gravar por cima de um {}."""
    mp = tmp_path / "vibe_projeto.json"
    (tmp_path / "vibe_projeto.json.bak").write_text(json.dumps({
        "versao": 1,
        "identidade": {"id": "abc", "donoNome": "Formatura"},
        "camadas": [{"nome": "V1"}],
        "decupagens": {"fala": "DECUPADO_FALA_manifest.json"},
    }), encoding="utf-8")
    mp.write_text("{lixo corrompido", encoding="utf-8")

    acervos.registrar(str(tmp_path), "Cartão 1", str(tmp_path / "ACERVO_cartao-1_manifest.json"))

    mem = json.loads(mp.read_text(encoding="utf-8"))
    assert mem["identidade"] == {"id": "abc", "donoNome": "Formatura"}
    assert mem["camadas"] == [{"nome": "V1"}]
    assert mem["decupagens"]["fala"] == "DECUPADO_FALA_manifest.json"
    assert mem["acervos"] == {"Cartão 1": "ACERVO_cartao-1_manifest.json"}


def test_recuperar_do_bak_nao_sacrifica_o_bak_bom(tmp_path):
    """Aposentar o unico backup bom ANTES de o os.replace dar certo deixaria os
    dois arquivos lixo se a troca falhasse (PermissionError e rotina no Windows)."""
    bom = json.dumps({"versao": 1, "identidade": {"id": "abc"}, "decupagens": {}})
    (tmp_path / "vibe_projeto.json.bak").write_text(bom, encoding="utf-8")
    (tmp_path / "vibe_projeto.json").write_text("{lixo corrompido", encoding="utf-8")

    acervos.registrar(str(tmp_path), "A", str(tmp_path / "ACERVO_a_manifest.json"))

    assert (tmp_path / "vibe_projeto.json.bak").read_text(encoding="utf-8") == bom


def test_raiz_json_nao_dict_cai_no_bak(tmp_path):
    """json.load aceita null/[]/"texto": devolver isso faria o .get seguinte
    estourar AttributeError em vez de cair no .bak."""
    (tmp_path / "vibe_projeto.json.bak").write_text(
        json.dumps({"versao": 1, "identidade": {"id": "abc"}}), encoding="utf-8")
    (tmp_path / "vibe_projeto.json").write_text("null", encoding="utf-8")

    acervos.registrar(str(tmp_path), "A", str(tmp_path / "ACERVO_a_manifest.json"))

    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["identidade"] == {"id": "abc"}
    assert mem["acervos"] == {"A": "ACERVO_a_manifest.json"}


def test_escrever_duas_vezes_deixa_bak_com_o_anterior(tmp_path):
    acervos.registrar(str(tmp_path), "A", str(tmp_path / "ACERVO_a_manifest.json"))
    primeiro = (tmp_path / "vibe_projeto.json").read_text(encoding="utf-8")

    acervos.registrar(str(tmp_path), "B", str(tmp_path / "ACERVO_b_manifest.json"))

    assert (tmp_path / "vibe_projeto.json.bak").read_text(encoding="utf-8") == primeiro
    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"] == {"A": "ACERVO_a_manifest.json", "B": "ACERVO_b_manifest.json"}


def test_escrita_que_falha_nao_toca_o_arquivo_nem_deixa_tmp(tmp_path):
    mp = tmp_path / "vibe_projeto.json"
    original = json.dumps({"versao": 1, "identidade": {"id": "abc"}})
    mp.write_text(original, encoding="utf-8")

    with pytest.raises(TypeError):
        acervos._escrever(str(mp), {"x": object()})

    assert mp.read_text(encoding="utf-8") == original
    assert [p.name for p in tmp_path.iterdir()] == ["vibe_projeto.json"]


def test_tmp_tem_pid_e_nao_colide_com_o_do_pipeline(tmp_path):
    """O decupar_pipeline usa <arquivo>.tmp; os dois processos podem escrever ao
    mesmo tempo (painel abrindo o projeto enquanto uma decupagem termina)."""
    alheio = tmp_path / "vibe_projeto.json.tmp"
    alheio.write_text("do outro processo", encoding="utf-8")

    acervos.registrar(str(tmp_path), "A", str(tmp_path / "ACERVO_a_manifest.json"))

    assert alheio.read_text(encoding="utf-8") == "do outro processo"
    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"] == {"A": "ACERVO_a_manifest.json"}


def test_valor_caminho_ignora_caixa_do_drive(tmp_path):
    """abspath nao normaliza caixa no Windows: caminho vindo do painel com o drive
    em minuscula gravaria o caminho inteiro e mataria o 'sobrevive a copia'."""
    pasta = str(tmp_path)
    alvo = os.path.join(pasta, "ACERVO_x_manifest.json")
    trocado = alvo[0].swapcase() + alvo[1:]

    acervos.registrar(pasta, "X", trocado)

    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"]["X"] == "ACERVO_x_manifest.json"


def test_registrar_manifesto_fora_da_pasta_guarda_caminho_inteiro(tmp_path):
    """Basename de manifesto que mora fora vira ponteiro pendurado: resolver
    juntaria com a pasta de trabalho e nao acharia nada."""
    fora = tmp_path / "outro"
    fora.mkdir()
    pasta = tmp_path / "trabalho"
    pasta.mkdir()
    alvo = str(fora / "ACERVO_x_manifest.json")

    acervos.registrar(str(pasta), "X", alvo)

    mem = json.loads((pasta / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"]["X"] == alvo
    assert mem["decupagens"]["movimento"] == alvo


def test_registrar_manifesto_na_pasta_guarda_so_o_basename(tmp_path):
    acervos.registrar(str(tmp_path), "X", str(tmp_path / "ACERVO_x_manifest.json"))

    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"]["X"] == "ACERVO_x_manifest.json"
    assert mem["decupagens"]["movimento"] == "ACERVO_x_manifest.json"


def test_fundir_pula_arquivo_que_o_acervo_ja_tem():
    velho = {"takes": [{"src": "a", "in": 0, "out": 2}],
             "originais": {"a": "F:/ev/a.mov"},
             "proxies": {}, "resolucoes": {"F:/ev/a.mov": [1920, 1080]},
             "lixo": [{"src": "a", "in": 9, "out": 10}],
             "sequencia": {"fps": 30}, "originais_dir": "F:/ev"}
    novo = {"takes": [{"src": "a", "in": 5, "out": 6}, {"src": "b", "in": 0, "out": 3}],
            "originais": {"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
            "proxies": {}, "resolucoes": {"F:/ev/b.mov": [3840, 2160]},
            "lixo": [], "sequencia": {"fps": 30}, "originais_dir": "F:/ev"}

    out, pulados = acervos.fundir(velho, novo)

    assert [t["src"] for t in out["takes"]] == ["a", "b"]
    assert pulados == ["a"]
    assert out["originais"] == {"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"}
    assert out["resolucoes"] == {"F:/ev/a.mov": [1920, 1080], "F:/ev/b.mov": [3840, 2160]}
    assert len(out["lixo"]) == 1


def test_fundir_em_acervo_vazio_e_igual_a_refazer():
    novo = {"takes": [{"src": "b"}], "originais": {"b": "F:/ev/b.mov"}}
    out, pulados = acervos.fundir({}, novo)
    assert out["takes"] == novo["takes"]
    assert pulados == []


def test_fundir_preserva_o_nome_de_exibicao_do_velho():
    velho = {"takes": [], "originais": {}, "acervo_nome": "FEIRA"}
    out, _ = acervos.fundir(velho, {"takes": [], "originais": {}})
    assert out["acervo_nome"] == "FEIRA"


def test_fundir_recusa_colisao_de_src_com_caminhos_diferentes():
    """A recusa de colisao mora na fusao, e viajou junto com ela pro modulo leve:
    a biblioteca de acervos funde igual e tem o MESMO risco de corromper."""
    velho = {"takes": [{"src": "C0001"}], "originais": {"C0001": "F:/CARD1/C0001.MP4"}}
    novo = {"takes": [{"src": "C0001"}], "originais": {"C0001": "F:/CARD2/C0001.MP4"}}
    with pytest.raises(acervos.ErroDeAcervo) as e:
        acervos.fundir(velho, novo)
    assert "C0001" in str(e.value)


def test_pipeline_continua_expondo_o_nome_antigo():
    """A suite de acervos chama P._fundir_manifestos; o alias mantem o contrato
    enquanto a implementacao muda de casa."""
    from brain import decupar_pipeline as P
    assert P._fundir_manifestos is acervos.fundir
    assert P.ErroDeAcervo is acervos.ErroDeAcervo
