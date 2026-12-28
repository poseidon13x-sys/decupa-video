"""Contratos P2-C: decisões de assunto vivem somente no manifesto de origem."""
import json

from brain import acervos as ACV
from brain import assuntos_nomeados as AN
from brain import biblioteca as B


def _modelo(versao="1"):
    return {"id": "sface", "versao": versao, "preprocessamento": "v1"}


def _manifesto():
    return {
        "sequencia": {"fps": 24},
        "originais": {"A": "F:/Evento/C0001.MP4"},
        "takes": [{"src": "A", "in": 1, "out": 2, "pilha": "ouro"}],
        "lixo": [],
        "anotacoes": {"schema": 1, "fala": {"mantem": True}, "campo_futuro": {"x": 1}},
    }


def _candidato(score=.8, *, orig="f:/evento/c0001.mp4", frame=24):
    return {"eventoId": "evento-1", "orig": orig, "inFrame": frame,
            "outFrame": 48, "score": score,
            "quadroJustificativa": {"indice": 2, "hash": "quadro"},
            "janelasVisiveis": [{"inFrame": 25, "outFrame": 40}],
            "janelasFps": 60,
            "rostoVencedor": {"bbox": [1, 2, 3, 4]}, "embedding": [0.1, 0.2]}


def _registrado():
    manifesto = _manifesto()
    manifesto, uid = AN.criar_assunto(manifesto, "Carlos", "pessoa", _modelo(), ["a" * 64],
                                       uuid_factory=lambda: "carlos-1")
    return AN.registrar_candidatos(manifesto, uid, [_candidato()], modelo=_modelo()), uid


def test_aprovacao_e_rejeicao_sobrevivem_ao_refazer_sem_biometria():
    manifesto, uid = _registrado()
    manifesto = AN.aplicar_decisoes(manifesto, uid, [{"orig": "F:/EVENTO/C0001.MP4", "inFrame": 24,
                                                       "decisao": "aprovado", "decididoEm": 10}])
    refeito = AN.registrar_candidatos(manifesto, uid, [_candidato(.91)], modelo=_modelo("2"))
    ocorrencia = refeito["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"][0]
    assert ocorrencia["decisao"] == "aprovado" and ocorrencia["score"] == .91
    assert ocorrencia["janelasFps"] == 60
    assert refeito["anotacoes"]["assuntos_nomeados"][uid]["modelo"]["versao"] == "2"
    assert "embedding" not in json.dumps(refeito) and "bbox" not in json.dumps(refeito)

    rejeitado = AN.aplicar_decisoes(refeito, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                                    "decisao": "rejeitado", "decisaoTs": 20}])
    assert rejeitado["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"][0]["decisao"] == "rejeitado"


def test_decisao_mais_recente_vence_e_sem_data_a_nova_e_posterior():
    manifesto, uid = _registrado()
    manifesto = AN.aplicar_decisoes(manifesto, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                                       "decisao": "aprovado", "decididoEm": 20}])
    velha = AN.aplicar_decisoes(manifesto, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                                  "decisao": "rejeitado", "decisaoTs": 10}])
    assert velha["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"][0]["decisao"] == "aprovado"
    nova = AN.aplicar_decisoes(velha, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                             "decisao": "rejeitado"}])
    assert nova["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"][0]["decisao"] == "rejeitado"


def test_uuid_nao_e_nome_e_join_canonico_reporta_orfa_sem_apagar():
    manifesto, primeiro = _registrado()
    manifesto, segundo = AN.criar_assunto(manifesto, "Carlos", "pessoa", _modelo(), ["b" * 64],
                                           uuid_factory=lambda: "carlos-2")
    manifesto = AN.registrar_candidatos(manifesto, segundo, [_candidato(orig="F:/evento/orfao.mp4", frame=9)],
                                         modelo=_modelo())
    manifesto = AN.renomear_assunto(manifesto, primeiro, "Carlos da noiva")
    resultado = AN.montar_indice_e_juntar(manifesto, "EVENTO-1", [
        {"orig": "F:\\EVENTO\\C0001.MP4", "inFrame": 24, "src": "A"}
    ])
    assert resultado["takes"][0]["assuntos"] == [primeiro]
    assert resultado["orfãs"][0]["assunto_uuid"] == segundo
    assert set(manifesto["anotacoes"]["assuntos_nomeados"]) == {primeiro, segundo}


def test_fundir_preserva_anotacoes_mescla_uuid_e_decisao_humana():
    velho, uid = _registrado()
    velho = AN.aplicar_decisoes(velho, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                              "decisao": "aprovado", "decididoEm": 20}])
    novo, _ = _registrado()
    novo = AN.aplicar_decisoes(novo, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                            "decisao": "rejeitado", "decisaoTs": 10}])
    fundido, _ = ACV.fundir(velho, novo)
    assunto = fundido["anotacoes"]["assuntos_nomeados"][uid]
    assert assunto["ocorrencias"][0]["decisao"] == "aprovado"
    assert fundido["anotacoes"]["fala"] == {"mantem": True}
    assert fundido["anotacoes"]["campo_futuro"] == {"x": 1}


def test_fundir_manifesto_vazio_nao_perde_anotacoes_e_biblioteca_as_preserva(tmp_path):
    manifesto, uid = _registrado()
    vazio, _ = ACV.fundir({"anotacoes": manifesto["anotacoes"], "acervo_nome": "X"}, _manifesto())
    assert uid in vazio["anotacoes"]["assuntos_nomeados"]

    pasta = tmp_path / "origem"
    pasta.mkdir()
    (pasta / "DECUPADO_OURO_manifest.json").write_text(json.dumps(manifesto), encoding="utf-8")
    saida = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "Teste", str(tmp_path / "biblioteca"))
    publicado = json.loads(open(saida["manifesto"], encoding="utf-8").read())
    assert publicado["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"][0]["eventoIdOrigem"] == "evento-1"


def test_refazer_remove_candidato_neutro_antigo_mas_preserva_decisoes_humanas():
    manifesto, uid = _registrado()
    neutro = AN.registrar_candidatos(manifesto, uid, [], modelo=_modelo("2"))
    assert neutro["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"] == []

    decidido = AN.aplicar_decisoes(manifesto, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                                       "decisao": "rejeitado", "decididoEm": 10}])
    refeito = AN.registrar_candidatos(decidido, uid, [], modelo=_modelo("2"))
    assert refeito["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"][0]["decisao"] == "rejeitado"


def test_timestamp_de_tipos_incompativeis_nao_estoura_e_anotacoes_sempre_tem_schema():
    velho, uid = _registrado()
    velho = AN.aplicar_decisoes(velho, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                              "decisao": "aprovado", "decididoEm": "2026-07-21T10:00:00Z"}])
    novo, _ = _registrado()
    novo = AN.aplicar_decisoes(novo, uid, [{"orig": "F:/evento/C0001.mp4", "inFrame": 24,
                                            "decisao": "rejeitado", "decisaoTs": 30}])
    fundido, _ = ACV.fundir(velho, novo)
    assert fundido["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"][0]["decisao"] == "rejeitado"
    assert AN.mesclar_anotacoes({"fala": {}}, {"campo": 1})["schema"] == 1
