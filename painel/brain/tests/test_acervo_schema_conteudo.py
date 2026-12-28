# -*- coding: utf-8 -*-
"""Fatia 6B: `schema_version` e impressão de conteúdo como campos ADITIVOS.

A trava desta fatia é NÃO RE-CHAVEAR: o editor tem 13 acervos com ~8 mil takes e
nenhum pode precisar ser regerado. Por isso cada teste aqui responde a uma de
três perguntas: o acervo antigo continua valendo? o campo novo sobrevive à
fusão? a identidade dos takes ficou EXATAMENTE onde estava?
"""
import json

from brain import acervos


def _man(takes=None, originais=None, **extra):
    base = {"sequencia": {"fps": 30}, "originais_dir": "F:/ev",
            "originais": originais if originais is not None else {"a": "F:/ev/a.mov"},
            "proxies": {}, "resolucoes": {}, "orientacoes": {},
            "takes": takes if takes is not None else [{"src": "a", "in": 0, "out": 2}],
            "lixo": []}
    base.update(extra)
    return base


def _identidades(man):
    """A identidade que a casa usa hoje: arquivo + ponto de entrada.

    É a mesma de `reclassificar._chave` (src + in) — se ela mudar, todo take
    curado pelo editor viraria outro take."""
    return [(str(t.get("src")), t.get("in"))
            for chave in ("takes", "lixo") for t in (man.get(chave) or [])]


# ---------------------------------------------------------------- schema_version

def test_manifesto_antigo_sem_o_campo_e_versao_1():
    """Os 20 manifestos reais do editor não têm o campo. Ausência = versão 1,
    dita explicitamente, nunca erro."""
    assert acervos.versao_do_manifesto(_man()) == 1
    assert acervos.versao_do_manifesto({}) == 1
    assert acervos.versao_do_manifesto(None) == 1
    # lixo no campo (edição à mão, outra ferramenta) também cai em 1
    assert acervos.versao_do_manifesto({"schema_version": "abacaxi"}) == 1


def test_manifesto_carimbado_diz_a_versao_de_hoje():
    man = _man()
    acervos.carimbar(man)
    assert man["schema_version"] == acervos.MANIFESTO_SCHEMA
    assert acervos.versao_do_manifesto(man) == acervos.MANIFESTO_SCHEMA


def test_carimbar_nao_mexe_na_identidade_de_take_nenhum():
    """A trava do não re-chavear no ponto de gravação."""
    man = _man(takes=[{"src": "a", "in": 0, "out": 2}, {"src": "b", "in": 7, "out": 9}])
    antes = json.dumps(_identidades(man), sort_keys=True)
    copia_dos_takes = json.dumps(man["takes"], sort_keys=True)

    acervos.carimbar(man)

    assert json.dumps(_identidades(man), sort_keys=True) == antes
    assert json.dumps(man["takes"], sort_keys=True) == copia_dos_takes


# ------------------------------------------------------- impressão de conteúdo

def test_impressao_nao_muda_quando_so_o_caminho_muda(tmp_path):
    """Letra de drive muda, conteúdo não (lei da casa). Se o caminho entrasse na
    impressão, religar D:->I: faria o acervo inteiro parecer material novo."""
    a = tmp_path / "CARD1" / "C0001.MP4"
    b = tmp_path / "CARD2" / "C0001.MP4"
    for p in (a, b):
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"mesmo material" * 100)

    assert acervos.impressao_de_conteudo(str(a)) == acervos.impressao_de_conteudo(str(b))
    assert acervos.impressao_de_conteudo(str(a))


def test_impressao_separa_dois_arquivos_de_mesmo_nome(tmp_path):
    """A dor documentada: dois cartões repetem C0001 e o acervo recusa somar.
    O campo aditivo não resolve a recusa (isso seria re-chavear) — mas passa a
    registrar, em disco, que são materiais diferentes."""
    a = tmp_path / "CARD1" / "C0001.MP4"
    b = tmp_path / "CARD2" / "C0001.MP4"
    for p, conteudo in ((a, b"cerimonia" * 100), (b, b"festa" * 100)):
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(conteudo)

    assert acervos.impressao_de_conteudo(str(a)) != acervos.impressao_de_conteudo(str(b))


def test_impressao_de_midia_fora_de_alcance_e_vazia(tmp_path):
    """Drive desconectado no fim da decupagem não pode derrubar a gravação."""
    assert acervos.impressao_de_conteudo(str(tmp_path / "nao-existe.mov")) == ""
    assert acervos.impressao_de_conteudo("") == ""
    assert acervos.impressao_de_conteudo(None) == ""


def test_carimbar_grava_a_impressao_dos_originais_alcancaveis(tmp_path):
    boa = tmp_path / "a.mov"
    boa.write_bytes(b"conteudo da a" * 50)
    man = _man(originais={"a": str(boa), "b": str(tmp_path / "sumiu.mov")})

    acervos.carimbar(man)

    assert man["conteudo"]["a"] == acervos.impressao_de_conteudo(str(boa))
    # mídia fora de alcance NÃO entra com valor falso: fica de fora
    assert "b" not in man["conteudo"]


def test_manifesto_sem_impressao_continua_valido(tmp_path):
    """Os 8 mil takes que já existem não têm o campo — e nada pode quebrar."""
    velho = _man()
    novo = _man(takes=[{"src": "b", "in": 0, "out": 3}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"})
    out, pulados = acervos.fundir(velho, novo)
    assert _identidades(out) == [("a", 0), ("b", 0)]
    assert out.get("conteudo", {}) == {}


# --------------------------------------------------------- fundir sem silêncio

def test_fundir_preserva_campo_que_so_o_novo_tem():
    """`relinks` está em 8 dos 20 manifestos reais e NÃO é tratado na fusão:
    hoje ele desaparece calado quando só o lado novo tem."""
    velho = _man()
    novo = _man(takes=[{"src": "b", "in": 0, "out": 1}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
                relinks=[{"de": "D:/x", "para": "I:/x"}],
                campo_do_futuro={"qualquer": 1})

    out, _pulados = acervos.fundir(velho, novo)

    assert out["relinks"] == [{"de": "D:/x", "para": "I:/x"}]
    assert out["campo_do_futuro"] == {"qualquer": 1}


def test_fundir_preserva_impressao_dos_dois_lados():
    velho = _man(conteudo={"a": "1:aaa"})
    novo = _man(takes=[{"src": "b", "in": 0, "out": 1}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
                conteudo={"b": "1:bbb"})

    out, _ = acervos.fundir(velho, novo)

    assert out["conteudo"] == {"a": "1:aaa", "b": "1:bbb"}


def test_fundir_sobe_para_a_versao_mais_nova():
    """v1 (sem campo) + v2 = v2: o resultado carrega a união dos campos, então
    ele é pelo menos tão novo quanto o mais novo dos dois."""
    velho = _man()                                  # sem schema_version = v1
    novo = _man(takes=[{"src": "b", "in": 0, "out": 1}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
                schema_version=2)

    out, _ = acervos.fundir(velho, novo)

    assert out["schema_version"] == 2


def test_fundir_relata_conflito_com_nome_e_contagem():
    velho = _man(campo_x="do velho", campo_y=1)
    novo = _man(takes=[{"src": "b", "in": 0, "out": 1}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
                campo_x="do novo", campo_y=2)

    relato = {}
    out, _ = acervos.fundir(velho, novo, relato=relato)

    # precedência: o acervo VELHO manda (é a curadoria de meses)
    assert out["campo_x"] == "do velho" and out["campo_y"] == 1
    assert relato["conflitos"] == 2
    assert sorted(relato["campos"]) == ["campo_x", "campo_y"]


def test_fundir_avisa_alto_quando_ninguem_pediu_relato(capsys):
    """Sem canal de relato, o conflito vai pra saída — nunca some calado."""
    velho = _man(campo_x="do velho")
    novo = _man(takes=[{"src": "b", "in": 0, "out": 1}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
                campo_x="do novo")

    acervos.fundir(velho, novo)

    saida = capsys.readouterr().out
    assert "campo_x" in saida
    assert "AVISO" in saida


def test_fundir_sem_conflito_nao_enche_a_tela(capsys):
    velho = _man()
    novo = _man(takes=[{"src": "b", "in": 0, "out": 1}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"})
    relato = {}

    acervos.fundir(velho, novo, relato=relato)

    assert capsys.readouterr().out == ""
    assert relato["conflitos"] == 0 and relato["campos"] == []


def test_fundir_nao_re_chaveia_nenhum_take():
    """A trava da fatia: a identidade (arquivo + entrada) de cada take do acervo
    velho sai da fusão igual à que entrou, e o take inteiro também."""
    velho = _man(takes=[{"src": "a", "in": 0, "out": 2}, {"src": "a", "in": 40, "out": 45}],
                 originais={"a": "F:/ev/a.mov"},
                 lixo=[{"src": "a", "in": 90, "out": 95}])
    novo = _man(takes=[{"src": "b", "in": 0, "out": 3}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
                conteudo={"b": "1:bbb"}, schema_version=2)
    antes = json.dumps(velho["takes"] + velho["lixo"], sort_keys=True)
    ids_antes = _identidades(velho)

    out, _ = acervos.fundir(velho, novo)

    assert json.dumps(out["takes"][:2] + out["lixo"][:1], sort_keys=True) == antes
    assert _identidades(out)[:2] == ids_antes[:2]


def test_fundir_em_acervo_vazio_tambem_preserva_campo_novo():
    """O atalho 'somar == refazer' de acervo sem conteúdo copiava o novo inteiro,
    mas descartava o que só o VELHO tinha (nome de exibição era exceção)."""
    velho = {"takes": [], "originais": {}, "acervo_nome": "FEIRA",
             "relinks": [{"de": "D:", "para": "I:"}]}
    novo = _man(schema_version=2)

    out, _ = acervos.fundir(velho, novo)

    assert out["acervo_nome"] == "FEIRA"
    assert out["relinks"] == [{"de": "D:", "para": "I:"}]
    assert out["schema_version"] == 2


def test_fundir_nao_da_alarme_falso_em_campo_com_dono(capsys):
    """`perfil_decupagem` tem dono: o `_combinar_perfis_decupagem` do pipeline
    resolve os dois lados em volta da fusão. Contar isso como conflito encheria a
    tela do editor de aviso em toda soma de rodadas com perfis diferentes."""
    velho = _man(perfil_decupagem={"schema": 1, "aplicacoes": [{"perfil_id": "p1"}]})
    novo = _man(takes=[{"src": "b", "in": 0, "out": 1}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
                perfil_decupagem={"schema": 1, "aplicacoes": [{"perfil_id": "p2"}]})
    relato = {}

    acervos.fundir(velho, novo, relato=relato)

    assert relato["conflitos"] == 0
    assert capsys.readouterr().out == ""


def test_fundir_sozinha_nao_perde_o_perfil_que_so_o_novo_tem():
    """A biblioteca funde SEM o dono do `perfil_decupagem` do lado (ela não chama
    `_combinar_perfis_decupagem`). Ali o perfil que só o novo tinha sumia calado —
    declarar o campo como 'tem dono' não pode virar desculpa pra ele sumir."""
    velho = _man()
    novo = _man(takes=[{"src": "b", "in": 0, "out": 1}],
                originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
                perfil_decupagem={"schema": 1, "aplicacoes": [{"perfil_id": "p2"}]})

    out, _ = acervos.fundir(velho, novo)

    assert out["perfil_decupagem"] == {"schema": 1, "aplicacoes": [{"perfil_id": "p2"}]}


def test_fundir_em_acervo_vazio_nao_perde_o_perfil_do_velho():
    velho = {"takes": [], "originais": {},
             "perfil_decupagem": {"schema": 1, "aplicacoes": [{"perfil_id": "p1"}]}}
    novo = _man()

    out, _ = acervos.fundir(velho, novo)

    assert out["perfil_decupagem"] == {"schema": 1, "aplicacoes": [{"perfil_id": "p1"}]}


def test_soma_com_perfis_diferentes_combina_e_nao_avisa(capsys, tmp_path):
    """A prova pelo caminho de verdade: o perfil combinado é o que fica."""
    from brain import decupar_pipeline as P

    midia_a, midia_b = tmp_path / "a.mov", tmp_path / "b.mov"
    midia_a.write_bytes(b"aaa" * 100)
    midia_b.write_bytes(b"bbb" * 100)
    velho = _man(takes=[{"src": "a", "in": 0, "out": 2, "pilha": "ouro"}],
                 originais={"a": str(midia_a)}, resolucoes={str(midia_a): [1920, 1080]},
                 perfil_decupagem={"schema": 1, "preset_base": "bruto",
                                   "aplicacoes": [{"perfil_id": "p1", "fontes": ["a"]}]})
    (tmp_path / "ACERVO_x_manifest.json").write_text(
        json.dumps(velho, ensure_ascii=False), encoding="utf-8")
    novo = _man(takes=[{"src": "b", "in": 0, "out": 3, "pilha": "ouro"}],
                originais={"b": str(midia_b)}, resolucoes={str(midia_b): [1920, 1080]},
                perfil_decupagem={"schema": 1, "preset_base": "bruto",
                                  "aplicacoes": [{"perfil_id": "p2", "fontes": ["b"]}]})

    _m, _x, saiu, _p = P._gravar_entrega(
        str(tmp_path), "ACERVO_x", novo, "cronologica", somar=True)

    ids = sorted(a.get("perfil_id") for a in saiu["perfil_decupagem"]["aplicacoes"])
    assert ids == ["p1", "p2"]
    assert "AVISO" not in capsys.readouterr().out


# ------------------------------------------------ caminho real de gravação

def test_entrega_carimba_versao_e_impressao_sem_re_chavear(tmp_path):
    from brain import decupar_pipeline as P

    midia = tmp_path / "a.mov"
    midia.write_bytes(b"material bruto" * 80)
    dados = _man(takes=[{"src": "a", "in": 0, "out": 2, "pilha": "ouro"}],
                 originais={"a": str(midia)},
                 resolucoes={str(midia): [1920, 1080]})
    ids_antes = _identidades(dados)

    _m, _x, saiu, _p = P._gravar_entrega(str(tmp_path), "ACERVO_x", dados, "cronologica")

    assert saiu["schema_version"] == acervos.MANIFESTO_SCHEMA
    assert saiu["conteudo"]["a"] == acervos.impressao_de_conteudo(str(midia))
    assert _identidades(saiu) == ids_antes


def test_manifesto_v1_em_disco_continua_sendo_somado(tmp_path):
    """Manifesto gravado antes desta fatia (sem os dois campos) segue somando."""
    from brain import decupar_pipeline as P

    midia_a = tmp_path / "a.mov"
    midia_a.write_bytes(b"aaa" * 100)
    midia_b = tmp_path / "b.mov"
    midia_b.write_bytes(b"bbb" * 100)
    velho = _man(takes=[{"src": "a", "in": 0, "out": 2, "pilha": "ouro"}],
                 originais={"a": str(midia_a)},
                 resolucoes={str(midia_a): [1920, 1080]})
    velho.pop("schema_version", None)
    (tmp_path / "ACERVO_x_manifest.json").write_text(
        json.dumps(velho, ensure_ascii=False), encoding="utf-8")
    novo = _man(takes=[{"src": "b", "in": 0, "out": 3, "pilha": "ouro"}],
                originais={"b": str(midia_b)},
                resolucoes={str(midia_b): [1920, 1080]})

    _m, _x, saiu, pulados = P._gravar_entrega(
        str(tmp_path), "ACERVO_x", novo, "cronologica", somar=True)

    assert pulados == []
    assert _identidades(saiu) == [("a", 0), ("b", 0)]
    assert saiu["schema_version"] == acervos.MANIFESTO_SCHEMA
    assert saiu["conteudo"]["b"] == acervos.impressao_de_conteudo(str(midia_b))
