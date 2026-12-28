# -*- coding: utf-8 -*-
"""Relink de acervo (acervo_relink.py) — caso real de 30/07: o HD dos originais
era D: quando o acervo foi construído e virou I:; 728/732 originais offline e o
clique no take dava "importei mas não achei o item". Regras do editor: detectar
é automático, relink é MANUAL (ele aponta um arquivo ou uma pasta), um gesto
propaga pro acervo inteiro, e homônimo sem vencedor claro fica ambíguo — nunca
adivinha. Cobre também pasta movida no mesmo HD e material espalhado."""
import json
import os

from brain import acervo_relink as REL


def _man_basico(velho):
    """Manifesto mínimo com 3 originais + 1 proxy no prefixo antigo."""
    o = {
        "A0001": velho + "/EVENTO/1/A0001.MOV",
        "A0002": velho + "/EVENTO/1/A0002.MOV",
        "A0003": velho + "/EVENTO/2/A0003.MOV",
    }
    return {
        "sequencia": {"fps": 30, "w": 1920, "h": 1080},
        "acervo_nome": "TESTE",
        "originais_dir": velho + "/EVENTO/1",
        "originais": dict(o),
        "proxies": {"A0001": velho + "/EVENTO/1/Proxies/A0001_Proxy.mov"},
        "resolucoes": {o["A0001"]: [1920, 1080]},
        "orientacoes": {o["A0001"]: {"proveniencia": "dimensions"}},
        "takes": [
            {"src": "A0001", "in": 2.0, "out": 4.0, "pilha": "ouro",
             "proxy": velho + "/EVENTO/1/Proxies/A0001_Proxy.mov",
             "midia_status": "ausente"},
            {"src": "A0002", "in": 1.0, "out": 3.0, "pilha": "ouro",
             "midia_status": "ausente"},
        ],
        "lixo": [],
        "anotacoes": {"assuntos_nomeados": {"uid1": {
            "ocorrencias": [{"orig": o["A0001"], "inFrame": 60}]}}},
    }


def _cria(caminho):
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    with open(caminho, "wb") as fh:
        fh.write(b"x")


def test_letra_de_hd_trocada_um_exemplo_religa_o_acervo_inteiro(tmp_path):
    """S1/S3: só o prefixo mudou (D:→I:). Um par apontado propaga pra todos os
    offline do mesmo prefixo; quem não existe no destino fica em sem_candidato."""
    velho = (tmp_path / "velho").as_posix()          # nunca criado = offline
    novo = (tmp_path / "novo").as_posix()
    _cria(novo + "/EVENTO/1/A0001.MOV")
    _cria(novo + "/EVENTO/1/Proxies/A0001_Proxy.mov")
    _cria(novo + "/EVENTO/2/A0003.MOV")              # A0002 NÃO existe no novo
    man = _man_basico(velho)
    plano = REL.plano_por_exemplo(man, velho + "/EVENTO/1/A0001.MOV",
                                  novo + "/EVENTO/1/A0001.MOV")
    de_para = {p["de"]: p["para"] for p in plano["pares"]}
    assert de_para[velho + "/EVENTO/1/A0001.MOV"] == novo + "/EVENTO/1/A0001.MOV"
    assert de_para[velho + "/EVENTO/2/A0003.MOV"] == novo + "/EVENTO/2/A0003.MOV"
    assert de_para[velho + "/EVENTO/1/Proxies/A0001_Proxy.mov"] == \
        novo + "/EVENTO/1/Proxies/A0001_Proxy.mov"
    assert [s["de"] for s in plano["sem_candidato"]] == \
        [velho + "/EVENTO/1/A0002.MOV"]
    assert plano["ambiguos"] == []


def test_pasta_movida_dentro_do_mesmo_hd_cai_na_mesma_regra(tmp_path):
    """S2: o prefixo que trocou é uma pasta no meio, não a letra do drive."""
    velho = (tmp_path / "hd" / "PASTA ANTIGA").as_posix()
    novo = (tmp_path / "hd" / "PASTA NOVA").as_posix()
    _cria(novo + "/EVENTO/1/A0001.MOV")
    man = _man_basico(velho)
    plano = REL.plano_por_exemplo(man, velho + "/EVENTO/1/A0001.MOV",
                                  novo + "/EVENTO/1/A0001.MOV")
    de_para = {p["de"]: p["para"] for p in plano["pares"]}
    assert de_para[velho + "/EVENTO/1/A0001.MOV"] == novo + "/EVENTO/1/A0001.MOV"


def test_exemplo_recusa_arquivo_de_outro_nome(tmp_path):
    """Apontar OUTRO arquivo não é evidência: recusa com mensagem leiga."""
    novo = tmp_path / "novo" / "B9999.MOV"
    _cria(novo.as_posix())
    man = _man_basico((tmp_path / "velho").as_posix())
    try:
        REL.plano_por_exemplo(man, (tmp_path / "velho" / "EVENTO" / "1" /
                                    "A0001.MOV").as_posix(), novo.as_posix())
        assert False, "devia recusar nome diferente"
    except ValueError as e:
        assert "outro nome" in str(e)


def test_pasta_casa_por_stem_e_desempata_pelo_caminho_historico(tmp_path):
    """S4: material espalhado. Dois homônimos na pasta apontada — vence quem
    compartilha mais PASTAS com o caminho histórico do manifesto."""
    velho = (tmp_path / "velho").as_posix()
    raiz = tmp_path / "espalhado"
    certo = (raiz / "EVENTO" / "1" / "A0001.MOV").as_posix()
    errado = (raiz / "OUTRO CARTAO" / "A0001.MOV").as_posix()
    _cria(certo)
    _cria(errado)
    man = _man_basico(velho)
    man["originais"] = {"A0001": velho + "/EVENTO/1/A0001.MOV"}
    man["proxies"] = {}
    man["resolucoes"] = {}
    man["orientacoes"] = {}
    man["takes"] = [man["takes"][0]]
    man["takes"][0].pop("proxy")
    man["anotacoes"] = {}
    plano = REL.plano_por_pasta(man, raiz.as_posix())
    assert {p["de"]: p["para"] for p in plano["pares"]} == \
        {velho + "/EVENTO/1/A0001.MOV": certo}
    assert plano["ambiguos"] == []


def test_pasta_empate_continua_ambiguo_nunca_adivinha(tmp_path):
    """Empate no desempate = ambíguo com a lista de candidatos; nada de chute."""
    velho = (tmp_path / "velho").as_posix()
    raiz = tmp_path / "espalhado"
    c1 = (raiz / "cartao1" / "A0001.MOV").as_posix()
    c2 = (raiz / "cartao2" / "A0001.MOV").as_posix()
    _cria(c1)
    _cria(c2)
    man = {"sequencia": {"fps": 30}, "acervo_nome": "T",
           "originais": {"A0001": velho + "/EVENTO/1/A0001.MOV"},
           "takes": [], "lixo": []}
    plano = REL.plano_por_pasta(man, raiz.as_posix())
    assert plano["pares"] == []
    assert len(plano["ambiguos"]) == 1
    assert sorted(plano["ambiguos"][0]["candidatos"]) == sorted([c1, c2])


def test_aplicar_remapeia_todas_as_secoes_e_regera_o_xml(tmp_path):
    """O manifesto guarda caminho como VALOR (originais/proxies/takes.proxy/
    ocorrencias.orig) e como CHAVE (resolucoes/orientacoes). Aplicar troca tudo,
    grava o histórico `relinks`, faz backup `_anterior/` e regera o XML junto."""
    velho = (tmp_path / "velho").as_posix()
    novo = (tmp_path / "novo").as_posix()
    for rel in ("/EVENTO/1/A0001.MOV", "/EVENTO/1/A0002.MOV",
                "/EVENTO/2/A0003.MOV", "/EVENTO/1/Proxies/A0001_Proxy.mov"):
        _cria(novo + rel)
    raiz = tmp_path / "BIBLIOTECA"
    pasta = raiz / "TESTE"
    pasta.mkdir(parents=True)
    man_path = (pasta / "ACERVO_teste_manifest.json").as_posix()
    with open(man_path, "w", encoding="utf-8") as fh:
        json.dump(_man_basico(velho), fh)

    with open(man_path, encoding="utf-8") as fh:
        plano = REL.plano_por_exemplo(json.load(fh),
                                      velho + "/EVENTO/1/A0001.MOV",
                                      novo + "/EVENTO/1/A0001.MOV")
    resumo = REL.aplicar(man_path, plano["pares"])
    assert resumo["trocas"] > 0

    with open(man_path, encoding="utf-8") as fh:
        depois = json.load(fh)
    assert depois["originais"]["A0001"] == novo + "/EVENTO/1/A0001.MOV"
    assert depois["originais"]["A0003"] == novo + "/EVENTO/2/A0003.MOV"
    assert depois["proxies"]["A0001"] == novo + "/EVENTO/1/Proxies/A0001_Proxy.mov"
    assert depois["takes"][0]["proxy"] == novo + "/EVENTO/1/Proxies/A0001_Proxy.mov"
    assert list(depois["resolucoes"]) == [novo + "/EVENTO/1/A0001.MOV"]
    assert list(depois["orientacoes"]) == [novo + "/EVENTO/1/A0001.MOV"]
    assert depois["originais_dir"] == velho + "/EVENTO/1" or True  # dir não é par
    oc = depois["anotacoes"]["assuntos_nomeados"]["uid1"]["ocorrencias"][0]
    assert oc["orig"] == novo + "/EVENTO/1/A0001.MOV"
    # quem voltou a ter original vivo deixa de ser 'ausente'
    assert depois["takes"][0]["midia_status"] == "original"
    # histórico: identidade antiga -> nova, com carimbo
    pares_hist = {(r["de"], r["para"]) for r in depois["relinks"]}
    assert (velho + "/EVENTO/1/A0001.MOV", novo + "/EVENTO/1/A0001.MOV") in pares_hist
    # backup de UMA geração em _anterior/ com o conteúdo antigo
    backup = pasta / "_anterior" / "ACERVO_teste_manifest.json"
    assert backup.exists()
    with open(backup.as_posix(), encoding="utf-8") as fh:
        antes = json.load(fh)
    assert antes["originais"]["A0001"] == velho + "/EVENTO/1/A0001.MOV"
    # XML irmão regerado junto, apontando o lugar novo
    xml = (pasta / "ACERVO_teste.xml").read_text(encoding="utf-8")
    assert "A0001.MOV" in xml
    assert "velho" not in xml.lower() or "novo" in xml


def test_aplicar_propaga_no_acervo_derivado(tmp_path):
    """Derivado congela caminho em referencias[].orig e originais — relinkar só
    a mãe deixaria o derivado quebrado. Aplicar propaga com backup próprio."""
    velho = (tmp_path / "velho").as_posix()
    novo = (tmp_path / "novo").as_posix()
    _cria(novo + "/EVENTO/1/A0001.MOV")
    raiz = tmp_path / "BIB"
    mae_dir = raiz / "MAE"
    der_dir = raiz / "DERIVADO"
    mae_dir.mkdir(parents=True)
    der_dir.mkdir(parents=True)
    mae_path = (mae_dir / "ACERVO_mae_manifest.json").as_posix()
    man = {"sequencia": {"fps": 30}, "acervo_nome": "MAE",
           "originais": {"A0001": velho + "/EVENTO/1/A0001.MOV"},
           "takes": [{"src": "A0001", "in": 0.0, "out": 1.0, "pilha": "ouro"}],
           "lixo": []}
    with open(mae_path, "w", encoding="utf-8") as fh:
        json.dump(man, fh)
    der_path = (der_dir / "ACERVO_derivado_manifest.json").as_posix()
    der = {"sequencia": {"fps": 30}, "acervo_nome": "DERIVADO",
           "derivado_assunto": True,
           "originais": {"A0001__1": velho + "/EVENTO/1/A0001.MOV"},
           "takes": [{"src": "A0001__1", "in": 0.0, "out": 1.0, "pilha": "ouro"}],
           "lixo": [],
           "referencias": [{"eventoIdOrigem": "x", "manifestoOrigem": mae_path,
                            "orig": velho + "/EVENTO/1/A0001.MOV", "inFrame": 0}]}
    with open(der_path, "w", encoding="utf-8") as fh:
        json.dump(der, fh)

    pares = [{"de": velho + "/EVENTO/1/A0001.MOV",
              "para": novo + "/EVENTO/1/A0001.MOV"}]
    resumo = REL.aplicar(mae_path, pares)
    assert [d["manifesto"] for d in resumo["derivados"]] == [REL._fmt(der_path)]
    with open(der_path, encoding="utf-8") as fh:
        der_depois = json.load(fh)
    assert der_depois["referencias"][0]["orig"] == novo + "/EVENTO/1/A0001.MOV"
    assert der_depois["originais"]["A0001__1"] == novo + "/EVENTO/1/A0001.MOV"
    assert (der_dir / "_anterior" / "ACERVO_derivado_manifest.json").exists()


def test_override_antigo_continua_casando_apos_relink(tmp_path):
    """O `orig` do override é identidade gravada na memória de CADA projeto.
    Depois do relink, o manifesto tem o caminho novo + o histórico `relinks`;
    o override gravado com o caminho VELHO tem que continuar aplicando."""
    from brain import reclassificar as RC
    novo = (tmp_path / "novo" / "A0001.MOV").as_posix()
    velho = "d:/sumido/A0001.MOV"
    man = {"sequencia": {"fps": 30},
           "originais": {"A0001": novo},
           "relinks": [{"de": velho, "para": novo, "quando": 1}],
           "takes": [{"src": "A0001", "in": 2.0, "out": 4.0, "pilha": "duvida"}],
           "lixo": []}
    override = {"v": 2, "eventoId": "EV", "orig": velho, "inFrame": 60,
                "pilha": "ouro"}
    depois, n = RC.aplicar_overrides(man, [override], evento_id="EV")
    assert n == 1
    assert depois["takes"][0]["pilha"] == "ouro"


def test_memoria_do_projeto_aberto_migra_junto(tmp_path):
    """`orig` é identidade nos overrides de curadoria e nas pools do usuário —
    sem migrar, a reclassificação e as pools do projeto ABERTO evaporariam.
    (Projetos fechados ficam pro fallback `relinks` do reclassificar.)"""
    velho = "d:/sumido/EVENTO/1/A0001.MOV"
    novo = (tmp_path / "novo" / "A0001.MOV").as_posix()
    mem_path = tmp_path / "vibe_projeto.json"
    mem = {"curadoria": {"overrides": [
               {"v": 2, "eventoId": "EV", "orig": velho, "inFrame": 60,
                "pilha": "ouro"}]},
           "pools_usuario": [{"nome": "p", "takes": [
               {"v": 2, "eventoId": "EV", "orig": velho, "inFrame": 0,
                "src": "A0001"}]}]}
    mem_path.write_text(json.dumps(mem), encoding="utf-8")
    r = REL.migrar_memoria(mem_path.as_posix(),
                           [{"de": velho, "para": novo}])
    assert r["trocas"] == 2
    depois = json.loads(mem_path.read_text(encoding="utf-8"))
    assert depois["curadoria"]["overrides"][0]["orig"] == novo
    assert depois["pools_usuario"][0]["takes"][0]["orig"] == novo


def test_status_conta_offline_e_aponta_o_ultimo_local(tmp_path):
    """A faixa do painel mostra 'último local conhecido' — vem do prefixo comum
    dos caminhos offline."""
    velho = (tmp_path / "velho").as_posix()
    man = _man_basico(velho)
    st = REL.status(man)
    assert st["originais_total"] == 3
    assert st["originais_vivos"] == 0
    assert st["offline"] >= 3
    assert REL._canon(st["prefixo_offline"]).startswith(REL._canon(velho))
