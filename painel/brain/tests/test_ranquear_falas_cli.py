# -*- coding: utf-8 -*-
"""`brain/falas/ranquear_falas_cli.py` — melhores falas (heurística/IA/Jev) em `falas/melhores.json`.

Nenhum teste fala com a rede: `urllib.request.urlopen` é trocado por um
transporte falso; `custos.registrar` e o cache do Jev vão para listas/tmp.
Contratos: heurística sempre e grátis; a IA vê `F<n>`, nunca o `trechoId`;
id inventado é descartado e contado; falha mantém a heurística e preenche
`iaErro`; saída 0 sempre; mescla sob a trava do próprio arquivo."""
import io
import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from brain import acervos
from brain.falas import livro as LIVRO
from brain.falas import ranquear_falas_cli as CLI
from brain.ia import catalogo as CAT
from brain.ia import jev as JEV
from brain.util import custos as CUSTOS

FIX = Path(__file__).resolve().parent / "fixtures" / "falas"
RAIZ = Path(__file__).resolve().parents[2]


class _Resposta(object):
    def __init__(self, dado):
        self._b = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._b

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _chat(conteudo, custo=0.002):
    return {"id": "gen-1", "model": "openai/gpt-6-luna",
            "choices": [{"message": {"content": json.dumps(conteudo, ensure_ascii=False)},
                         "finish_reason": "stop"}],
            "usage": {"cost": custo, "prompt_tokens": 300, "completion_tokens": 80,
                      "completion_tokens_details": {"reasoning_tokens": 20}}}


class Transporte(object):
    """Grava os pedidos; `notas(refs)` decide o que a «IA» devolve."""

    def __init__(self, notas=None, jev=None, erro=None):
        self.pedidos = []
        self.notas = notas or (lambda refs: [{"ref": r, "score": (60 + i) % 101, "motivo": "fala boa %d" % i}
                                             for i, r in enumerate(refs)])
        self.jev = jev
        self.erro = erro

    def __call__(self, req, timeout=None):
        corpo = json.loads(req.data.decode("utf-8"))
        self.pedidos.append((req.full_url, corpo))
        if self.erro:
            raise urllib.error.HTTPError(req.full_url, self.erro, "erro", {}, io.BytesIO(b"falhou"))
        if req.full_url.endswith("/decisions"):
            return _Resposta(self.jev(corpo) if self.jev else {
                "model": JEV.MODELO, "usage": {"cost": 0.0001},
                "answers": {"soundbite": {"type": "score", "score": 3.2, "confidence": 0.8}}})
        texto = _texto_usuario(corpo)
        refs = texto.split("Rótulos desta vez: ")[1].strip().split(", ")
        return _Resposta(_chat({"notas": self.notas(refs)}))

    def chat(self):
        return [c for u, c in self.pedidos if not u.endswith("/decisions")]


def _texto_usuario(corpo):
    msg = [m for m in corpo["messages"] if m["role"] == "user"][-1]["content"]
    if isinstance(msg, list):
        return "\n".join(p.get("text", "") for p in msg)
    return msg


@pytest.fixture
def ambiente(tmp_path, monkeypatch):
    """Pasta com livro publicado (fixture inventada) + chave falsa + custos e
    cache do Jev isolados + catálogo = semente."""
    lote = tmp_path / "lotes" / "L1"
    lote.mkdir(parents=True)
    man = lote / "DECUPADO_FALA_manifest.json"
    shutil.copy(FIX / "manifesto_lote.json", man)
    LIVRO.publicar(tmp_path, "lote", str(man), lote="L1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-teste")
    custos = []
    monkeypatch.setattr(CUSTOS, "registrar", lambda *a, **k: custos.append((a, k)) or True)
    monkeypatch.setattr(JEV, "pasta_cache", lambda raiz=None: tmp_path / "_jev_cache")
    monkeypatch.setattr(CAT, "carregar", lambda *a, **k: CAT.semente())
    monkeypatch.setattr("time.sleep", lambda s: None)

    def sem_rede(req, timeout=None):
        raise AssertionError("não era para chamar a rede")

    monkeypatch.setattr(urllib.request, "urlopen", sem_rede)
    return {"pasta": tmp_path, "custos": custos, "monkeypatch": monkeypatch}


def _rodar(capsys, *args):
    assert CLI.main(list(args)) == 0
    linhas = capsys.readouterr().out.strip().splitlines()
    assert linhas[-1].startswith("RESUMO ")
    return json.loads(linhas[-1][len("RESUMO "):]), linhas


def _usar(ambiente, transporte):
    ambiente["monkeypatch"].setattr(urllib.request, "urlopen", transporte)
    return transporte


def _melhores(pasta):
    return json.loads((Path(pasta) / "falas" / "melhores.json").read_text(encoding="utf-8"))


def _ids(pasta):
    return [t["id"] for t in LIVRO.trechos(pasta)]


# --------------------------------------------------------------- heurística
def test_heuristica_sempre_e_gratis(ambiente, capsys):
    res, linhas = _rodar(capsys, "--pasta", str(ambiente["pasta"]))
    ids = _ids(ambiente["pasta"])
    assert res["estado"] == "pronto" and res["trechos"] == len(ids) == res["heuristica"]
    assert res["ia"] == 0 and res["jev"] == 0 and res["custo_usd"] == 0
    assert any(l.startswith("PROGRESS ") for l in linhas)
    doc = _melhores(ambiente["pasta"])
    assert doc["schema"] == 1 and doc["impressao"] and doc["geradoEm"] and doc["pesosVersao"]
    assert set(doc["heuristica"]) == set(ids)
    for nota in doc["heuristica"].values():
        assert 0 <= nota["score"] <= 100 and nota["motivo"] and set(nota["partes"]) >= {"pilha", "asr"}
    assert doc["ia"] == {} and doc["iaErro"] == ""
    assert len(res["top"]) == 5 and res["top"][0]["fonte"] == "heuristica"
    assert res["top"] == sorted(res["top"], key=lambda x: -x["score"])
    assert ambiente["custos"] == []
    # o livro passa a projetar a nota
    assert all(t["scoreFonte"] == "heuristica" for t in LIVRO.trechos(ambiente["pasta"]))


def test_sem_trechos_e_argumento_ruim_saem_com_zero(tmp_path, capsys):
    res, _ = _rodar(capsys, "--pasta", str(tmp_path))
    assert res["estado"] == "sem-trechos"
    assert not (tmp_path / "falas" / "melhores.json").exists()
    res, _ = _rodar(capsys, "--pastaerrada", "x")
    assert res["estado"] == "falhou"


def test_mescla_sob_a_trava_do_proprio_arquivo(ambiente, capsys):
    chamadas = []
    original = acervos.com_trava

    def espia(mp, fn):
        chamadas.append(mp)
        return original(mp, fn)

    ambiente["monkeypatch"].setattr(acervos, "com_trava", espia)
    _rodar(capsys, "--pasta", str(ambiente["pasta"]))
    assert os.path.normcase(CLI.caminho(ambiente["pasta"])) in [os.path.normcase(c) for c in chamadas]
    assert (Path(ambiente["pasta"]) / "falas" / "melhores.json").exists()


def test_escopo_todo_substitui_heuristica_e_escopo_parcial_mescla(ambiente, capsys):
    p = CLI.caminho(ambiente["pasta"])
    acervos._escrever(p, {"heuristica": {"velho.id.0": {"score": 1, "motivo": "x"}},
                          "ia": {"velho.id.0": {"score": 5, "motivo": "y"}}})
    _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--lote", "L1")
    doc = _melhores(ambiente["pasta"])
    assert "velho.id.0" in doc["heuristica"] and doc["escopo"] == {"lote": "L1"}
    _rodar(capsys, "--pasta", str(ambiente["pasta"]))
    doc = _melhores(ambiente["pasta"])
    assert "velho.id.0" not in doc["heuristica"]
    assert "velho.id.0" in doc["ia"]            # nota da IA nunca some sozinha


# ----------------------------------------------------------------------- IA
def test_ia_ve_rotulos_nunca_o_trecho_id_e_descarta_inventado(ambiente, capsys):
    def notas(refs):
        out = [{"ref": r, "score": 70 + i, "motivo": "abre o tema com emoção"} for i, r in enumerate(refs)]
        out[0]["score"] = 140                                   # fora da faixa
        out.append({"ref": "F99", "score": 99, "motivo": "inventado"})
        out.append({"ref": ids[0], "score": 99, "motivo": "id de verdade não vale"})
        out[1]["motivo"] = "muito longo " * 20                  # cortado em 90
        return out

    ids = _ids(ambiente["pasta"])
    tr = _usar(ambiente, Transporte(notas=notas))
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia")
    assert len(tr.chat()) == 1
    corpo = tr.chat()[0]
    texto = json.dumps(corpo, ensure_ascii=False)
    for tid in ids:
        assert tid not in texto and tid.split(".")[0] not in texto
    assert "F1 |" in texto
    assert corpo["provider"] == {"require_parameters": True, "data_collection": "deny"}
    assert corpo["response_format"]["type"] == "json_schema"
    assert corpo["session_id"].startswith("decupa-falas-melhores-")
    assert "temperature" not in corpo                          # Luna não aceita
    assert res["estado"] == "pronto" and res["iaModelo"] == "openai/gpt-6-luna"
    assert res["idsDescartados"] == 2
    assert "rótulo inventado" in res["iaErro"] and "fora de 0–100" in res["iaErro"]
    doc = _melhores(ambiente["pasta"])
    com_texto = [t for t in LIVRO.trechos(ambiente["pasta"]) if t["textoEfetivo"]]
    assert len(doc["ia"]) == len(com_texto) - 1 == res["ia"]
    for nota in doc["ia"].values():
        assert 0 <= nota["score"] <= 100 and len(nota["motivo"]) <= 90 and nota["h"]
        assert nota["modelo"] == "openai/gpt-6-luna"
    assert doc["iaModelo"] == "openai/gpt-6-luna" and doc["iaEm"]
    assert res["custo_usd"] == pytest.approx(0.002)
    assert [a[0] for a, k in ambiente["custos"]] == ["falas_melhores"]
    assert ambiente["custos"][0][1]["tokens"]["raciocinio"] == 20
    assert res["top"][0]["fonte"] == "ia"
    assert any(t["scoreFonte"] == "ia" for t in LIVRO.trechos(ambiente["pasta"]))


def test_ia_nao_repete_sem_forcar(ambiente, capsys):
    tr = _usar(ambiente, Transporte())
    _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia")
    assert len(tr.chat()) == 1
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia")
    assert len(tr.chat()) == 1 and res["ia"] == 0
    assert any("--forcar" in a for a in res["avisos"])
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia", "--forcar")
    assert len(tr.chat()) == 2 and res["ia"] > 0
    # texto efetivo mudou (editor riscou) → só esse trecho volta para a IA
    t = [t for t in LIVRO.trechos(ambiente["pasta"]) if "comida" in t["texto"]][0]
    LIVRO.decidir(ambiente["pasta"], t["id"], {"palavrasFora": [{"i": 1, "word": "comida", "start": 40.4}]})
    _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia")
    assert len(tr.chat()) == 3
    linhas = [l for l in _texto_usuario(tr.chat()[-1]).splitlines() if l.startswith("F") and " | " in l]
    assert len(linhas) == 1 and "maravilhosa" in linhas[0] and "comida" not in linhas[0]


def test_ia_falha_mantem_heuristica_e_diz(ambiente, capsys):
    tr = _usar(ambiente, Transporte())
    _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia")
    antes = _melhores(ambiente["pasta"])["ia"]
    tr.erro = 400
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia", "--forcar")
    assert res["estado"] == "parcial" and "erro 400" in res["iaErro"]
    doc = _melhores(ambiente["pasta"])
    assert doc["ia"] == antes and doc["iaErro"] == res["iaErro"]
    assert len(doc["heuristica"]) == res["trechos"]


def test_ia_resposta_ilegivel_duas_vezes_vira_erro_leigo(ambiente, capsys):
    class Torta(Transporte):
        def __call__(self, req, timeout=None):
            self.pedidos.append((req.full_url, json.loads(req.data.decode("utf-8"))))
            return _Resposta(_chat("isto não é o formato", custo=0.001))

    tr = _usar(ambiente, Torta())
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia")
    assert len(tr.pedidos) == 2                                # 1 reparo
    assert res["estado"] == "parcial" and "fora do formato" in res["iaErro"]
    assert res["custo_usd"] == pytest.approx(0.002)
    assert _melhores(ambiente["pasta"])["heuristica"]


def test_sem_chave_grava_heuristica(ambiente, capsys, tmp_path):
    ambiente["monkeypatch"].delenv("OPENROUTER_API_KEY", raising=False)
    vazio = tmp_path / "vazio.env"
    vazio.write_text("", encoding="utf-8")
    ambiente["monkeypatch"].setenv("DECUPAR_DOTENV", str(vazio))
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia", "--jev")
    assert res["estado"] == "sem-chave" and "Ajustes" in res["iaErro"] and res["jevErro"]
    assert _melhores(ambiente["pasta"])["heuristica"]


def test_blocos_de_sessenta_com_rotulos_por_bloco(ambiente):
    tr = _usar(ambiente, Transporte())
    itens = [{"id": "fonte.h%03d.0" % i, "textoEfetivo": "fala número %d." % i, "pessoa": "Pessoa 1",
              "duracaoAposCortes": 5.0} for i in range(61)]
    r = CLI.ranquear_ia(itens, "openai/gpt-6-luna", "", "s")
    assert len(tr.chat()) == 2
    assert _texto_usuario(tr.chat()[1]).split("Rótulos desta vez: ")[1].strip() == "F1"
    assert len(r["notas"]) == 61 and r["erros"] == []


def test_trechos_limita_ia_e_avisa_id_desconhecido(ambiente, capsys):
    tr = _usar(ambiente, Transporte())
    alvo = [t for t in LIVRO.trechos(ambiente["pasta"]) if t["textoEfetivo"]][0]["id"]
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia", "--trechos", alvo + ",nao.existe.0")
    assert res["ia"] == 1 and any("não existem" in a for a in res["avisos"])
    assert set(_melhores(ambiente["pasta"])["ia"]) == {alvo}
    assert res["heuristica"] == res["trechos"]                 # heurística segue no escopo todo


def test_modelo_da_flag(ambiente, capsys):
    tr = _usar(ambiente, Transporte())
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--ia", "--modelo", "deepseek/deepseek-v4.1-flash")
    assert tr.chat()[0]["model"] == "deepseek/deepseek-v4.1-flash"
    assert res["iaModelo"] == "deepseek/deepseek-v4.1-flash"


# ----------------------------------------------------------------------- Jev
def test_jev_rubrica_em_ingles_e_state_so_com_o_trecho(ambiente, capsys):
    tr = _usar(ambiente, Transporte())
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--jev")
    pedidos = [c for u, c in tr.pedidos if u.endswith("/decisions")]
    assert pedidos and not tr.chat()
    p = pedidos[0]
    q = p["questions"]["soundbite"]
    assert q["type"] == "score" and "soundbite" in q["instructions"] and len(q["criteria"]) == 5
    assert set(p["state"]) == {"excerpt", "duration_s"}
    ids = _ids(ambiente["pasta"])
    assert not any(tid in json.dumps(pedidos, ensure_ascii=False) for tid in ids)
    doc = _melhores(ambiente["pasta"])
    assert doc["jevModelo"] == JEV.MODELO and doc["jevRubrica"] == CLI.RUBRICA_JEV
    nota = list(doc["jev"].values())[0]
    assert nota["score"] == 3.2 and nota["de"] == 4 and nota["confianca"] == 0.8 and nota["fonte"] == "jev"
    assert res["jev"] == len(doc["jev"]) and res["custo_usd"] > 0
    assert {a[0] for a, k in ambiente["custos"]} == {"falas_melhores"}
    assert (Path(ambiente["pasta"]) / "falas" / "decisoes_motor.jsonl").exists()


# ------------------------------------------------------------------ estimar
def test_estimar_nao_grava_nem_chama(ambiente, capsys):
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--estimar")
    assert res["estado"] == "estimativa"
    est = res["estimativa"]
    assert est["ia"]["chamadas"] == 1 and est["ia"]["usd"] > 0 and est["ia"]["usd_max"] >= est["ia"]["usd"]
    assert est["jev"]["pedidos"] == est["ia"]["trechos"]
    assert not (Path(ambiente["pasta"]) / "falas" / "melhores.json").exists()
    assert ambiente["custos"] == []


# ------------------------------------------------------------- validação pura
def test_validar_notas():
    mapa = {"F1": {"id": "a"}, "F2": {"id": "b"}}
    notas, cont = CLI.validar_notas({"notas": [
        {"ref": "f1", "score": 80.4, "motivo": "boa"}, {"ref": "F1", "score": 10, "motivo": "dup"},
        {"ref": "F2", "score": True, "motivo": "bool"}, {"ref": "F3", "score": 50, "motivo": "x"},
        {"ref": "a", "score": 50, "motivo": "id"}, "lixo"]}, mapa)
    assert notas == {"F1": {"score": 80, "motivo": "boa"}}
    assert cont == {"inventados": 2, "fora_da_faixa": 2, "repetidos": 1, "motivos_cortados": 0}
    assert CLI.validar_notas(None, mapa) == ({}, {"inventados": 0, "fora_da_faixa": 0, "repetidos": 0,
                                                  "motivos_cortados": 0})


def test_roda_pelo_caminho_do_script(ambiente):
    env = dict(os.environ, PYTHONUTF8="1")
    env.pop("OPENROUTER_API_KEY", None)
    r = subprocess.run([sys.executable, str(RAIZ / "brain" / "falas" / "ranquear_falas_cli.py"),
                        "--pasta", str(ambiente["pasta"])], capture_output=True, text=True,
                       encoding="utf-8", env=env, timeout=120)
    assert r.returncode == 0
    res = json.loads(r.stdout.strip().splitlines()[-1][len("RESUMO "):])
    assert res["estado"] == "pronto" and res["heuristica"] > 0


def test_heuristica_le_variante_e_qualidade_do_motor(ambiente, capsys):
    """Campos do motor 2.0 no take chegam à nota (pela projeção do livro ou,
    em livro antigo, pelo manifesto efetivo)."""
    man_p = Path(ambiente["pasta"]) / "lotes" / "L1" / "DECUPADO_FALA_manifest.json"
    man = json.loads(man_p.read_text(encoding="utf-8"))
    man["takes"][0]["variante"] = {"grupo": 1, "rank": 2, "escolhida": False}
    man["takes"][2]["qualidade"] = {"completa": True, "asr_media": 0.9}
    man_p.write_text(json.dumps(man, ensure_ascii=False), encoding="utf-8")
    _rodar(capsys, "--pasta", str(ambiente["pasta"]))
    por_texto = dict((t["texto"], t["id"]) for t in LIVRO.trechos(ambiente["pasta"]))
    heur = _melhores(ambiente["pasta"])["heuristica"]
    assert heur[por_texto[man["takes"][0]["texto"]]]["partes"]["variante"] == 0
    assert heur[por_texto[man["takes"][2]["texto"]]]["partes"]["completa"] == 15
