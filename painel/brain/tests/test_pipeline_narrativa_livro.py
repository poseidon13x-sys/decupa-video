# -*- coding: utf-8 -*-
"""FALAS — `pipeline_narrativa.py --livro` (+ `--criar-acervo-fala`): a entrega
publica no livro e NÃO reescreve `decupagens.fala` (P8); sem `--livro` o
comportamento antigo fica intocado (pino). `acervos.registrar_acervo_fala` cria o
manifesto mínimo do acervo de fala sem virar o movimento ativo (D6)."""
import json
import os
import shutil
from pathlib import Path

import pytest

from brain import acervos
from brain.falas import livro
from brain.narrativa import pipeline_narrativa as narrativa

RAIZ = Path(__file__).resolve().parents[2]
FIX = RAIZ / "brain" / "tests" / "fixtures" / "falas"


def _fala():
    return json.loads((FIX / "manifesto_lote.json").read_text(encoding="utf-8"))


def _manifest():
    return {"projeto_id": "proj-1", "projeto_nome": "teste 2", "clipes": []}


def test_sem_livro_o_comportamento_antigo_fica_intocado(tmp_path, monkeypatch):
    chamadas = []
    monkeypatch.setattr(narrativa, "_registrar_memoria",
                        lambda pasta, campo, p, ident=None: chamadas.append((campo, p, ident)))
    lote = tmp_path / "lote"
    lote.mkdir()
    man_path = str(lote / "DECUPADO_FALA_manifest.json")
    narrativa._entregar(str(lote), man_path, _fala(), None, _manifest())
    assert os.path.exists(man_path)
    assert chamadas == [("fala", man_path, {"id": "proj-1", "donoNome": "teste 2"})]
    assert not (tmp_path / "falas").exists()


def test_com_livro_publica_o_lote_e_nao_registra_memoria(tmp_path, monkeypatch):
    monkeypatch.setattr(narrativa, "_registrar_memoria",
                        lambda *a, **k: pytest.fail("com --livro a memória não é reescrita (P8)"))
    projeto = tmp_path / "_decupar" / "p1"
    lote = projeto / "lotes" / "2026-08-26T14-02"
    lote.mkdir(parents=True)
    man_path = str(lote / "DECUPADO_FALA_manifest.json")
    narrativa._entregar(str(lote), man_path, _fala(), None, _manifest(),
                        livro=str(projeto), livro_rotulo="evento · fila", livro_lote="2026-08-26T14-02")
    l = livro.ler(projeto)
    ent = l["entradas"]["lote:2026-08-26T14-02"]
    assert ent["tipo"] == "lote" and ent["estado"] == "ok" and ent["rotulo"] == "evento · fila"
    assert ent["manifesto"].replace("\\", "/") == man_path.replace("\\", "/")
    assert ent["pastaAnalise"].replace("\\", "/").endswith("2026-08-26T14-02/analise_fala")
    assert len(livro.trechos(projeto)) == 6
    # sem --livro-lote, o id do lote é a pasta do lote
    narrativa._entregar(str(lote), man_path, _fala(), None, _manifest(), livro=str(projeto))
    assert "lote:2026-08-26T14-02" in livro.ler(projeto)["entradas"]


def test_com_livro_e_acervo_publica_como_acervo(tmp_path, monkeypatch):
    monkeypatch.setattr(narrativa, "_registrar_memoria", lambda *a, **k: pytest.fail("memória não"))
    projeto = tmp_path / "_decupar" / "p1"
    lote = projeto / "falas" / "lotes" / "livre-1"
    lote.mkdir(parents=True)
    acervo = acervos.registrar_acervo_fala(str(projeto), "seq · fala")
    man_path = str(lote / "DECUPADO_FALA_manifest.json")
    narrativa._entregar(str(lote), man_path, _fala(), acervo, _manifest(), livro=str(projeto))
    doc = json.loads(Path(acervo).read_text(encoding="utf-8"))
    assert doc["anotacoes"]["fala"]["takes"], "publicar_fala continua embutindo no acervo"
    ent = livro.ler(projeto)["entradas"]["acervo:seq · fala"]
    assert ent["tipo"] == "acervo" and ent["acervo"] == "seq · fala"
    assert ent["manifesto"].replace("\\", "/") == acervo.replace("\\", "/")
    assert ent["pastaAnalise"].replace("\\", "/").endswith("livre-1/analise_fala")
    assert len(livro.trechos(projeto, {"acervo": "seq · fala"})) == 6


def test_registrar_acervo_fala_e_minimo_idempotente_e_nao_ativa(tmp_path):
    pasta = tmp_path / "_decupar" / "p1"
    pasta.mkdir(parents=True)
    (pasta / "vibe_projeto.json").write_text(json.dumps(
        {"versao": 1, "decupagens": {"movimento": "ACERVO_x_manifest.json"}, "acervos": {"x": "ACERVO_x_manifest.json"}}),
        encoding="utf-8")
    caminho = acervos.registrar_acervo_fala(str(pasta), "noivos · fala")
    assert os.path.exists(caminho)
    doc = json.loads(Path(caminho).read_text(encoding="utf-8"))
    for chave, valor in (("schema", 1), ("acervo_nome", "noivos · fala"), ("origem_takes", "fala"),
                         ("takes", []), ("lixo", []), ("anotacoes", {})):
        assert doc[chave] == valor, chave
    mem = json.loads((pasta / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"]["noivos · fala"] == os.path.basename(caminho)
    assert mem["decupagens"]["movimento"] == "ACERVO_x_manifest.json", "ativar=False"
    assert acervos.registrar_acervo_fala(str(pasta), "noivos · fala") == caminho
    assert len(json.loads((pasta / "vibe_projeto.json").read_text(encoding="utf-8"))["acervos"]) == 2
    with pytest.raises(acervos.ErroDeAcervo):
        acervos.registrar_acervo_fala(str(pasta), "  ")


def test_main_criar_acervo_fala_registra_e_usa_o_caminho(tmp_path, monkeypatch, capsys):
    projeto = tmp_path / "_decupar" / "p1"
    projeto.mkdir(parents=True)
    manifest = tmp_path / "manifest_sel.json"
    manifest.write_text(json.dumps(_manifest()), encoding="utf-8")
    lote = projeto / "falas" / "lotes" / "livre-1"
    vistos = {}

    def rodar_falso(manifest_path, pasta, ordem, modelo, **kw):
        vistos.update(kw)
        vistos["pasta"] = pasta
        vistos["ordem"] = ordem

    monkeypatch.setattr(narrativa, "rodar", rodar_falso)
    monkeypatch.setattr("sys.argv", ["pipeline_narrativa.py", str(manifest), str(lote),
                                     "--ordem", "cronologica", "--criar-acervo-fala", "seq · fala",
                                     "--livro", str(projeto), "--livro-rotulo", "seq · fala"])
    narrativa.main()
    assert vistos["acervo_manifest"] and os.path.exists(vistos["acervo_manifest"])
    assert vistos["livro"] == str(projeto) and vistos["livro_rotulo"] == "seq · fala"
    assert acervos.ler_mapa(str(projeto)) == {"seq · fala": os.path.basename(vistos["acervo_manifest"])}
    assert "ACERVO " in capsys.readouterr().out
    # sem --livro o pedido é recusado com ERRO leigo e nada roda
    vistos.clear()
    monkeypatch.setattr("sys.argv", ["pipeline_narrativa.py", str(manifest), str(lote),
                                     "--criar-acervo-fala", "x"])
    narrativa.main()
    assert not vistos and "ERRO" in capsys.readouterr().out


def test_main_sem_flags_novas_chama_rodar_como_antes(tmp_path, monkeypatch):
    manifest = tmp_path / "m.json"
    manifest.write_text(json.dumps(_manifest()), encoding="utf-8")
    vistos = {}
    monkeypatch.setattr(narrativa, "rodar", lambda *a, **kw: vistos.update(kw))
    monkeypatch.setattr("sys.argv", ["pipeline_narrativa.py", str(manifest), str(tmp_path / "lote")])
    narrativa.main()
    assert vistos == {"acervo_manifest": None, "speech_layer_out": None, "livro": None,
                      "livro_rotulo": "", "livro_lote": ""}


# ------------------------------------------- F4.7: nota heurística no livro
def _rodar_com_livro(tmp_path, monkeypatch, projeto):
    from brain.tests.asr_fakes import (palavras, preparar_pipeline, projeto_fala,
                                       transcript_de, vad_de)
    preparar_pipeline(monkeypatch, narrativa, chave_openrouter=None)
    blocos = (palavras("A gente começou a empresa em dois mil e dez.", 0.0),
              palavras("A gente começou a empresa em dois mil e", 8.0),
              palavras("A equipe fez um trabalho lindo naquele evento.", 20.0))
    man, pasta, _src = projeto_fala(tmp_path, transcript=transcript_de(*blocos),
                                    vad=vad_de(*blocos))
    narrativa.rodar(man, pasta, "cronologica", "small", livro=str(projeto),
                    livro_lote="L1", sem_sprites=True)
    return pasta


def test_com_livro_a_nota_heuristica_vai_para_melhores_json(tmp_path, monkeypatch):
    projeto = tmp_path / "_decupar" / "p1"
    projeto.mkdir(parents=True)
    # o que já existe fica: nota de IA de um trecho e heurística de outra entrega
    (projeto / "falas").mkdir()
    (projeto / "falas" / "melhores.json").write_text(json.dumps({
        "schema": 1, "heuristica": {"outro-trecho": {"score": 50, "motivo": "x", "partes": {}}},
        "ia": {"outro-trecho": {"score": 77, "motivo": "boa", "h": "0", "modelo": "m"}},
        "iaModelo": "m"}), encoding="utf-8")
    _rodar_com_livro(tmp_path, monkeypatch, projeto)
    doc = json.loads((projeto / "falas" / "melhores.json").read_text(encoding="utf-8"))
    ids = [t["id"] for t in livro.trechos(projeto, {"lote": "L1"})]
    assert len(ids) == 3 and set(ids) <= set(doc["heuristica"])
    assert doc["heuristica"]["outro-trecho"]["score"] == 50, "outras entregas ficam"
    assert doc["ia"]["outro-trecho"]["score"] == 77, "nota de IA nunca some sozinha"
    assert doc["escopo"] == {"lote": "L1"} and doc["pesosVersao"]
    notas = [doc["heuristica"][i] for i in ids]
    assert all(0 <= n["score"] <= 100 and n["motivo"] for n in notas)
    # a vencedora (completa) ganha da variação (incompleta) na nota
    por_pilha = dict((t["pilha"], doc["heuristica"][t["id"]]["score"])
                     for t in livro.trechos(projeto, {"lote": "L1"})[:2])
    assert por_pilha["ouro"] > por_pilha["variacao"]
    assert (projeto / "falas" / "melhores.json.bak").exists()


def test_sem_livro_nao_escreve_melhores_json(tmp_path, monkeypatch):
    from brain.tests.asr_fakes import (palavras, preparar_pipeline, projeto_fala,
                                       transcript_de, vad_de)
    preparar_pipeline(monkeypatch, narrativa, chave_openrouter=None)
    monkeypatch.setattr(narrativa, "_heuristica_no_livro",
                        lambda livro, escopo: pytest.fail("sem --livro não há notas")
                        if livro else 0)
    blocos = (palavras("A equipe fez um trabalho lindo naquele evento.", 0.0),)
    man, pasta, _src = projeto_fala(tmp_path, transcript=transcript_de(*blocos),
                                    vad=vad_de(*blocos))
    narrativa.rodar(man, pasta, "cronologica", "small", sem_sprites=True)
    assert not list(Path(tmp_path).rglob("melhores.json"))


def test_falha_das_notas_nao_derruba_a_entrega(tmp_path, monkeypatch, capsys):
    from brain.falas import ranquear_falas_cli as RANQ
    projeto = tmp_path / "_decupar" / "p1"
    projeto.mkdir(parents=True)

    def quebra(*a, **k):
        raise OSError("disco cheio")

    monkeypatch.setattr(RANQ, "_mesclar", quebra)
    pasta = _rodar_com_livro(tmp_path, monkeypatch, projeto)
    saida = capsys.readouterr().out
    assert "AVISO notas das falas não foram atualizadas" in saida
    assert "XML " in saida and os.path.exists(os.path.join(pasta, "DECUPADO_FALA_manifest.json"))
