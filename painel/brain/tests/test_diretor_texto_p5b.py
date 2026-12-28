import argparse
import json
import subprocess
import sys
from pathlib import Path

import pytest

from brain.editar import diretor as D
from brain.editar import montador as M
from brain import diretor_texto_cli as CLI


U1 = "11111111-1111-4111-8111-111111111111"
U2 = "22222222-2222-4222-8222-222222222222"


def _take(nome, assuntos=(), dur=3, janelas=None):
    return {"src": nome, "orig": "F:/" + nome + ".mov", "in": 0.0, "out": dur,
            "score": 1, "assunto_ids": list(assuntos),
            "assunto_janelas": janelas or {}}


def test_somente_filtra_e_uuid_desconhecido_recusa_antes_do_planejador():
    pool = [_take("carlos", [U1]), _take("bolo", [U2]), _take("geral")]
    filtrado, avisos = D.adaptar_pool_assuntos(pool, [{"id": U1, "uso": "somente"}], 2)
    assert [t["src"] for t in filtrado] == ["carlos"]
    assert avisos == []
    with pytest.raises(ValueError, match="assunto"):
        D.adaptar_pool_assuntos(pool, [{"id": "33333333-3333-4333-8333-333333333333", "uso": "somente"}], 2)


def test_priorizar_reserva_e_avisa_escassez_sem_apagar_fallback():
    pool = [_take("geral"), _take("carlos", [U1], dur=1), _take("bolo", [U2])]
    adaptado, avisos = D.adaptar_pool_assuntos(pool, [{"id": U1, "uso": "priorizar"}], 5)
    assert [t["src"] for t in adaptado] == ["carlos", "geral", "bolo"]
    assert avisos and "1,0" in avisos[0] and "5,0" in avisos[0]


def test_priorizar_assunto_fora_do_pool_completa_e_avisa_sem_abortar():
    # Spec §9 + §4.4: assunto aprovado SÓ em 'descartado' (fora do pool
    # ouro/variacao/duvida) e priorizado NÃO pode abortar a montagem —
    # completa com o resto e avisa, em vez de raise/SystemExit.
    pool = [_take("geral"), _take("bolo", [U2])]
    ausente = "44444444-4444-4444-8444-444444444444"
    adaptado, avisos = D.adaptar_pool_assuntos(
        pool, [{"id": ausente, "uso": "priorizar"}], 3)
    assert [t["src"] for t in adaptado] == ["geral", "bolo"]
    assert avisos and "descartado" in avisos[0].lower()


def test_recorte_de_assunto_fica_dentro_de_janela_visivel_e_do_take():
    take = {"in": 1.0, "out": 9.0, "fps_origem": 30,
            "janelasVisiveis": [{"inFrame": 90, "outFrame": 150}]}
    inicio, fim = M._corte_centrado(take, 4.0, {"corte": "source_mid"})
    assert 3.0 <= inicio < fim <= 5.0
    assert inicio >= take["in"] and fim <= take["out"]


def test_pool_movimento_anexa_uuid_e_janelas_so_de_aprovados():
    man = {"sequencia":{"fps":30}, "originais":{"A":"F:/A.mov"},
           "takes":[{"src":"A","in":1,"out":4,"pilha":"ouro"}], "lixo":[],
           "anotacoes":{"assuntos_nomeados":{U1:{"nome":"Carlos","ocorrencias":[
               {"orig":"F:/A.mov","inFrame":30,"decisao":"aprovado",
                "janelasVisiveis":[{"inFrame":45,"outFrame":75}]},
               {"orig":"F:/A.mov","inFrame":30,"decisao":"rejeitado"}]}}}}
    pool, _ = D.pool_movimento(man)
    assert pool[0]["assunto_ids"] == [U1]
    assert pool[0]["assunto_janelas"][U1] == [{"inFrame":45,"outFrame":75}]
    assert pool[0]["fps_origem"] == 30


def test_pool_movimento_usa_half_up_na_identidade_do_assunto_em_meio_frame():
    man = {
        "sequencia": {"fps": 25}, "originais": {"A": "F:/A.mov"},
        "takes": [{"src": "A", "in": 0.1, "out": 1, "pilha": "ouro"}],
        "lixo": [], "anotacoes": {"assuntos_nomeados": {U1: {
            "nome": "Carlos", "ocorrencias": [{
                "orig": "F:/A.mov", "inFrame": 3, "decisao": "aprovado"
            }]
        }}},
    }

    pool, _ = D.pool_movimento(man)

    assert pool[0]["assunto_ids"] == [U1]


def test_pool_converte_janela_legada_da_sequencia_para_o_fps_real_do_take():
    man = {
        "sequencia": {"fps": 30}, "originais": {"A": "F:/A.mov"},
        "takes": [{"src": "A", "in": 1, "out": 5, "pilha": "ouro",
                   "fps_origem": 60}], "lixo": [],
        "anotacoes": {"assuntos_nomeados": {U1: {
            "nome": "Carlos", "ocorrencias": [{
                "orig": "F:/A.mov", "inFrame": 30, "decisao": "aprovado",
                "janelasVisiveis": [{"inFrame": 45, "outFrame": 75}],
            }],
        }}},
    }

    pool, _ = D.pool_movimento(man)

    assert pool[0]["assunto_janelas"][U1] == [
        {"inFrame": 90, "outFrame": 150}
    ]


def test_cli_devolve_so_a_receita_validada_sem_chamar_planejador():
    selecionados = [{"id": "evento-1", "man": {"anotacoes": {
        "assuntos_nomeados": {U1: {"nome": "Carlos", "tipo": "parecido",
                                      "ocorrencias": [{"decisao": "aprovado"}]}}
    }}}]
    resposta = {"grupo": "entendi", "receita": {
        "corte": "regras", "fala": "off", "efeitos": [],
        "ousadia": "segura", "cronologico": False,
        "assuntos": [{"id": U1, "uso": "somente"}],
    }}

    resultado = CLI.executar(
        {"pedido": "Só o Carlos", "selecionados": selecionados},
        lambda _prompt: json.dumps(resposta))

    assert resultado == resposta


def test_cli_absoluto_funciona_fora_da_raiz_como_no_premiere(tmp_path):
    entrada = tmp_path / "entrada.json"
    entrada.write_text(json.dumps({"pedido": "quero glow", "selecionados": []}),
                       encoding="utf-8")
    script = Path(CLI.__file__).resolve()

    processo = subprocess.run([sys.executable, str(script), str(entrada)], cwd=tmp_path,
                              check=True, capture_output=True, text=True)

    assert json.loads(processo.stdout) == {
        "grupo": "nao_consigo_ainda", "codigo": "efeito_nao_disponivel"}


def test_contexto_real_aplica_receita_confirmada_antes_da_curadoria(tmp_path):
    manifesto = {
        "sequencia": {"fps": 30, "width": 1920, "height": 1080},
        "originais": {"A": "F:/A.mov", "B": "F:/B.mov"},
        "resolucoes": {},
        "takes": [
            {"src": "A", "in": 1, "out": 4, "pilha": "ouro", "score": 1},
            {"src": "B", "in": 1, "out": 4, "pilha": "ouro", "score": 1},
        ],
        "lixo": [],
        "anotacoes": {"assuntos_nomeados": {U1: {"nome": "Carlos", "ocorrencias": [
            {"orig": "F:/A.mov", "inFrame": 30, "decisao": "aprovado",
             "janelasVisiveis": [{"inFrame": 45, "outFrame": 75}]}
        ]}}},
    }
    caminho_manifesto = tmp_path / "mov.json"
    caminho_manifesto.write_text(json.dumps(manifesto), encoding="utf-8")
    caminho_receita = tmp_path / "receita.json"
    caminho_receita.write_text(json.dumps({"assuntos": [{"id": U1, "uso": "somente"}]}),
                                encoding="utf-8")
    vibe = {
        "camadas": [{"id": "c1", "bpm": 120, "primeiraBatida": 0,
                      "duracaoModo": "digitada", "duracaoValor": 2,
                      "musica": {"dur_s": 2}}],
        "decupagens": {"movimento": str(caminho_manifesto)},
    }
    args = argparse.Namespace(
        modo="batida", fonte="memoria", timeline=None, acervo=None,
        multibpm=None, cpm=0, corte="", motor_criativo=0,
        receita_criativa="", receita_texto=str(caminho_receita),
        generativo=0, efeitos=0, efeitos_permitidos="", roteiro_fala="",
        ousadia_criativa=0.5, narrativa="arco", cronologico=False,
        pasta=str(tmp_path),
    )

    contexto = D._construir_contexto(args, vibe)

    assert [take["src"] for take in contexto["pool"]] == ["A"]
    assert contexto["pool"][0]["janelasVisiveis"] == [{"inFrame": 45, "outFrame": 75}]


def test_contexto_materializa_acervo_derivado_ativo_antes_de_montar(
        tmp_path, monkeypatch):
    origem = tmp_path / "origem.json"
    origem.write_text(json.dumps({
        "sequencia": {"fps": 30},
        "originais": {"A": "F:/A.mov"},
        "proxies": {"A": "P:/A_PROXY.mov"},
        "takes": [{"src": "A", "in": 1, "out": 3,
                   "pilha": "ouro", "score": 1}],
        "lixo": [],
        "anotacoes": {"assuntos_nomeados": {U1: {
            "nome": "Carlos", "tipo": "parecido", "ocorrencias": [{
                "eventoIdOrigem": "evento-a", "orig": "F:/A.mov",
                "inFrame": 30, "decisao": "aprovado",
                "janelasVisiveis": [{"inFrame": 35, "outFrame": 55}],
            }]
        }}},
    }), encoding="utf-8")
    derivado = tmp_path / "ACERVO_carlos_manifest.json"
    derivado.write_text(json.dumps({
        "schema": 1, "acervo_nome": "Carlos", "derivado_assunto": True,
        "assunto_uuid": U1, "takes": [], "lixo": [],
        "referencias": [{
            "eventoIdOrigem": "evento-a", "orig": "F:/A.mov", "inFrame": 30,
            "manifestoOrigem": origem.name,
        }],
    }), encoding="utf-8")
    vibe = {
        "camadas": [{"id": "c1", "bpm": 120, "primeiraBatida": 0,
                     "duracaoModo": "digitada", "duracaoValor": 2,
                     "musica": {"dur_s": 2}}],
        "decupagens": {"movimento": str(derivado)},
    }
    args = argparse.Namespace(
        vibe=str(tmp_path / "vibe_projeto.json"),
        modo="batida", fonte="memoria", timeline=None, acervo=None,
        multibpm=None, cpm=0, corte="", motor_criativo=0,
        receita_criativa="", receita_texto=None, generativo=0, efeitos=0,
        efeitos_permitidos="", roteiro_fala="", ousadia_criativa=0.5,
        narrativa="arco", cronologico=False, pasta=str(tmp_path),
    )
    monkeypatch.setattr(D, "_enriquecer_hora_gravacao", lambda _man: None)

    contexto = D._construir_contexto(args, vibe)

    assert len(contexto["pool"]) == 1
    assert contexto["pool"][0]["orig"] == "F:/A.mov"
    assert contexto["pool"][0]["assunto_ids"] == [U1]


def test_vad_da_fala_legada_vem_da_pasta_do_manifesto_de_fala(
        tmp_path, monkeypatch):
    pasta_movimento = tmp_path / "movimento"
    pasta_fala = tmp_path / "fala"
    pasta_movimento.mkdir()
    (pasta_fala / "analise_fala" / "transcripts").mkdir(parents=True)
    movimento = pasta_movimento / "mov.json"
    movimento.write_text(json.dumps({
        "sequencia": {"fps": 30}, "originais": {"A": "F:/A.mov"},
        "takes": [{"src": "A", "in": 0, "out": 3,
                   "pilha": "ouro", "score": 1}], "lixo": [],
    }), encoding="utf-8")
    fala = pasta_fala / "fala.json"
    fala.write_text(json.dumps({
        "sequencia": {"fps": 30}, "originais": {"F": "F:/F.mov"},
        "takes": [{"src": "F", "in": 0, "out": 2,
                   "pilha": "ouro", "texto": "Oi"}], "lixo": [],
    }), encoding="utf-8")
    vad = {"fala": [[0.1, 1.8]], "dur": 2.0}
    (pasta_fala / "analise_fala" / "transcripts" / "F.vad.json").write_text(
        json.dumps(vad), encoding="utf-8")
    vibe = {
        "camadas": [{"id": "c1", "bpm": 120, "primeiraBatida": 0,
                     "duracaoModo": "digitada", "duracaoValor": 2,
                     "musica": {"dur_s": 2}}],
        "decupagens": {"movimento": str(movimento), "fala": str(fala)},
    }
    args = argparse.Namespace(
        vibe=str(tmp_path / "vibe_projeto.json"),
        modo="institucional", fonte="memoria", timeline=None, acervo=None,
        multibpm=None, cpm=0, corte="", motor_criativo=0,
        receita_criativa="", receita_texto=None, generativo=0, efeitos=0,
        efeitos_permitidos="", roteiro_fala="blocos_adotados.json", ousadia_criativa=0.5,
        narrativa="arco", cronologico=False, pasta=str(tmp_path),
    )
    monkeypatch.setattr(D, "_enriquecer_hora_gravacao", lambda _man: None)

    contexto = D._construir_contexto(args, vibe)

    assert contexto["vads_fala"] == {"F": vad}


def test_institucional_carrega_fala_legada_mesmo_sem_movimento(
        tmp_path, monkeypatch):
    fala = tmp_path / "fala.json"
    fala.write_text(json.dumps({
        "sequencia": {"fps": 30}, "originais": {"F": "F:/F.mov"},
        "takes": [{"src": "F", "in": 0, "out": 2,
                   "pilha": "ouro", "texto": "Depoimento"}], "lixo": [],
    }), encoding="utf-8")
    vibe = {
        "camadas": [{"id": "c1", "bpm": 120, "primeiraBatida": 0,
                     "duracaoModo": "digitada", "duracaoValor": 2,
                     "musica": {"dur_s": 2}}],
        "decupagens": {"fala": str(fala)},
    }
    args = argparse.Namespace(
        vibe=str(tmp_path / "vibe_projeto.json"),
        modo="institucional", fonte="memoria", timeline=None, acervo=None,
        multibpm=None, cpm=0, corte="", motor_criativo=0,
        receita_criativa="", receita_texto=None, generativo=0, efeitos=0,
        efeitos_permitidos="", roteiro_fala="blocos_adotados.json", ousadia_criativa=0.5,
        narrativa="arco", cronologico=False, pasta=str(tmp_path),
    )
    monkeypatch.setattr(D, "_enriquecer_hora_gravacao", lambda _man: None)

    contexto = D._construir_contexto(args, vibe)

    assert [take["texto"] for take in contexto["falapool"]] == ["Depoimento"]


def test_materializacao_derivada_preserva_lixo_e_nao_grava_copias(tmp_path):
    from brain import acervo_derivado as AD

    origem = tmp_path / "origem.json"
    origem.write_text(json.dumps({
        "sequencia": {"fps": 30}, "originais": {"D": "F:/D.mov"},
        "takes": [], "lixo": [{"src": "D", "in": 2, "out": 3, "score": 0.2}],
    }), encoding="utf-8")
    derivado_path = tmp_path / "derivado.json"
    derivado = {
        "derivado_assunto": True, "assunto_uuid": U1, "takes": [], "lixo": [],
        "referencias": [{"eventoIdOrigem": "e", "orig": "F:/D.mov",
                         "inFrame": 60, "manifestoOrigem": origem.name}],
    }
    derivado_path.write_text(json.dumps(derivado), encoding="utf-8")
    antes = derivado_path.read_text(encoding="utf-8")

    materializado = AD.materializar(derivado, str(derivado_path))

    assert materializado["takes"] == []
    assert len(materializado["lixo"]) == 1
    assert "pilha" not in materializado["lixo"][0]
    assert derivado_path.read_text(encoding="utf-8") == antes
