# -*- coding: utf-8 -*-
"""`brain/falas/resumir_falas_cli.py` — resumo do que foi dito em `falas/resumo.json` (§5.4).

Transporte falso no lugar da rede. Contratos: texto EFETIVO (pós-riscos);
rótulos A/P/F traduzidos de volta para fonteId/pessoaId/trechoId; inválidos
descartados e contados; `impressao` evita regerar calado; `--seco` sem rede;
custo `falas_resumo`; saída 0 sempre. Frases da fixture são inventadas."""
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

from brain.falas import livro as LIVRO
from brain.falas import resumir_falas_cli as CLI
from brain.ia import catalogo as CAT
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


def _resposta_ia():
    return {
        "porArquivo": [
            {"arquivo": "A1", "titulo": "Depoimentos (F1)", "resumo": "P1 fala do sonho realizado F1 e da comida.",
             "topicos": ["sonho", "comida", "sonho"], "citacoes": ["F1", "F99", "F5", "F1"]},
            {"arquivo": "A9", "titulo": "inventado", "resumo": "x", "topicos": [], "citacoes": []},
        ],
        "porPessoa": [
            {"pessoa": "P1", "resumo": "Conta do sonho (F1, F2).", "topicos": ["sonho"], "citacoes": ["F1", "F3"]},
            {"pessoa": "P7", "resumo": "ninguém", "topicos": [], "citacoes": []},
        ],
        "conjunto": {"resumo": "Uma festa com depoimentos emocionados.", "topicos": ["festa"],
                     "citacoes": ["F2", "F5"]},
    }


class Transporte(object):
    def __init__(self, conteudo=None, erro=None):
        self.pedidos = []
        self.conteudo = conteudo if conteudo is not None else _resposta_ia()
        self.erro = erro

    def __call__(self, req, timeout=None):
        self.pedidos.append(json.loads(req.data.decode("utf-8")))
        if self.erro:
            raise urllib.error.HTTPError(req.full_url, self.erro, "erro", {}, io.BytesIO(b"falhou"))
        return _Resposta({"id": "gen-2", "model": "openai/gpt-6-luna",
                          "choices": [{"message": {"content": json.dumps(self.conteudo, ensure_ascii=False)},
                                       "finish_reason": "stop"}],
                          "usage": {"cost": 0.003, "prompt_tokens": 900, "completion_tokens": 300}})


def _usuario(corpo):
    msg = [m for m in corpo["messages"] if m["role"] == "user"][-1]["content"]
    return "\n".join(p.get("text", "") for p in msg) if isinstance(msg, list) else msg


@pytest.fixture
def ambiente(tmp_path, monkeypatch):
    lote = tmp_path / "lotes" / "L1"
    lote.mkdir(parents=True)
    man = lote / "DECUPADO_FALA_manifest.json"
    shutil.copy(FIX / "manifesto_lote.json", man)
    LIVRO.publicar(tmp_path, "lote", str(man), lote="L1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-teste")
    custos = []
    monkeypatch.setattr(CUSTOS, "registrar", lambda *a, **k: custos.append((a, k)) or True)
    monkeypatch.setattr(CAT, "carregar", lambda *a, **k: CAT.semente())
    monkeypatch.setattr("time.sleep", lambda s: None)

    def sem_rede(req, timeout=None):
        raise AssertionError("não era para chamar a rede")

    monkeypatch.setattr(urllib.request, "urlopen", sem_rede)
    return {"pasta": tmp_path, "custos": custos, "monkeypatch": monkeypatch}


def _usar(ambiente, tr):
    ambiente["monkeypatch"].setattr(urllib.request, "urlopen", tr)
    return tr


def _rodar(capsys, *args):
    assert CLI.main(list(args)) == 0
    linhas = capsys.readouterr().out.strip().splitlines()
    assert linhas[-1].startswith("RESUMO ")
    return json.loads(linhas[-1][len("RESUMO "):]), linhas


def _doc(pasta):
    return json.loads((Path(pasta) / "falas" / "resumo.json").read_text(encoding="utf-8"))


def _sel(pasta):
    return CLI.selecionar(LIVRO.trechos(pasta))


# ----------------------------------------------------------------- seco
def test_seco_nao_chama_nem_grava_e_usa_texto_efetivo(ambiente, capsys):
    pasta = ambiente["pasta"]
    t = [t for t in LIVRO.trechos(pasta) if "comida" in t["texto"]][0]
    LIVRO.decidir(pasta, t["id"], {"palavrasFora": [{"i": 3, "word": "maravilhosa", "start": 41.2}]})
    res, linhas = _rodar(capsys, "--pasta", str(pasta), "--seco")
    assert res["estado"] == "seco" and res["estimativa"]["usd"] > 0
    d = res["dossie"]
    assert "A comida estava e o ambiente" in d and "maravilhosa" not in d   # texto efetivo
    assert "ARQUIVO A1" in d and "F1 [P1]" in d and "PESSOAS: P1 = " in d
    assert "Obrigado a todos" not in d                                    # variação fica de fora
    for tr in LIVRO.trechos(pasta):
        assert tr["id"] not in d and tr["fonteId"] not in d and tr["arquivo"] not in d
    assert any(l.startswith("PROGRESS ") for l in linhas)
    assert not (Path(pasta) / "falas" / "resumo.json").exists()
    assert ambiente["custos"] == []


def test_sem_trechos_e_so_escolhidas(ambiente, capsys, tmp_path_factory):
    vazio = tmp_path_factory.mktemp("vazio")
    res, _ = _rodar(capsys, "--pasta", str(vazio))
    assert res["estado"] == "sem-trechos"
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--so-escolhidas", "--seco")
    assert res["estado"] == "sem-trechos" and "escolhida" in res["motivo"]
    alvo = [t for t in LIVRO.trechos(ambiente["pasta"]) if t["pilha"] == "variacao"][0]
    LIVRO.decidir(ambiente["pasta"], alvo["id"], {"escolhido": True, "ordem": 1})
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]), "--so-escolhidas", "--seco")
    assert res["trechos"] == 1 and "Obrigado a todos que vieram." in res["dossie"]


# --------------------------------------------------------------- pronto
def test_pronto_traduz_rotulos_e_descarta_invalidos(ambiente, capsys):
    pasta = ambiente["pasta"]
    tr = _usar(ambiente, Transporte())
    res, _ = _rodar(capsys, "--pasta", str(pasta))
    assert res["estado"] == "pronto" and len(tr.pedidos) == 1
    corpo = tr.pedidos[0]
    assert corpo["provider"]["data_collection"] == "deny" and corpo["response_format"]["type"] == "json_schema"
    assert corpo["session_id"].startswith("decupa-falas-resumo-")
    txt = json.dumps(corpo, ensure_ascii=False)
    sel = _sel(pasta)
    for t in sel:
        assert t["id"] not in txt
    rot = CLI.rotulos(sel)
    f = dict((ref, t["id"]) for ref, t in rot["trechos"].items())
    doc = _doc(pasta)
    assert doc["schema"] == 1 and doc["modelo"] == "openai/gpt-6-luna" and doc["soEscolhidas"] is False
    assert doc["impressao"] and doc["geradoEm"] and doc["custoUsd"] == pytest.approx(0.003)
    assert doc["trechos"] == len(sel)
    fid = rot["arquivos"]["A1"]["id"]
    assert list(doc["porArquivo"]) == [fid]
    a1 = doc["porArquivo"][fid]
    assert a1["arquivo"] == rot["arquivos"]["A1"]["nome"]
    assert a1["titulo"] == "Depoimentos"
    assert "F1" not in a1["resumo"] and rot["pessoas"]["P1"]["nome"] in a1["resumo"]
    assert a1["topicos"] == ["sonho", "comida"]
    # F1 vale; F99 inventado; F5 é de outro arquivo (ABERTURA); F1 repetido não duplica
    assert a1["citacoes"] == [f["F1"]]
    pid = rot["pessoas"]["P1"]["id"]
    assert list(doc["porPessoa"]) == [pid] and doc["porPessoa"][pid]["nome"] == rot["pessoas"]["P1"]["nome"]
    assert doc["porPessoa"][pid]["resumo"] == "Conta do sonho."
    assert doc["conjunto"]["citacoes"] == [f["F2"], f["F5"]]
    assert rot["trechos"]["F5"]["fonteId"] != fid and rot["trechos"]["F3"]["pessoaId"] != pid
    assert doc["citacoesDescartadas"] == res["citacoesDescartadas"] >= 2
    assert doc["descartados"] == {"arquivos": 1, "pessoas": 1}
    assert [a[0] for a, k in ambiente["custos"]] == ["falas_resumo"]
    assert res["custo_usd"] == pytest.approx(0.003)


def test_mesma_impressao_nao_regera_sem_forcar(ambiente, capsys):
    pasta = ambiente["pasta"]
    tr = _usar(ambiente, Transporte())
    _rodar(capsys, "--pasta", str(pasta))
    res, _ = _rodar(capsys, "--pasta", str(pasta))
    assert res["estado"] == "atual" and len(tr.pedidos) == 1 and res["custo_usd"] == 0
    res, _ = _rodar(capsys, "--pasta", str(pasta), "--forcar")
    assert res["estado"] == "pronto" and len(tr.pedidos) == 2
    imp = _doc(pasta)["impressao"]
    t = [t for t in LIVRO.trechos(pasta) if "comida" in t["texto"]][0]
    LIVRO.decidir(pasta, t["id"], {"palavrasFora": [{"i": 1, "word": "comida", "start": 40.4}]})
    res, _ = _rodar(capsys, "--pasta", str(pasta))
    assert res["estado"] == "pronto" and len(tr.pedidos) == 3 and _doc(pasta)["impressao"] != imp
    res, _ = _rodar(capsys, "--pasta", str(pasta), "--modelo", "qwen/qwen3.8-flash")
    assert res["estado"] == "pronto" and tr.pedidos[-1]["model"] == "qwen/qwen3.8-flash"


def test_sem_chave(ambiente, capsys, tmp_path):
    ambiente["monkeypatch"].delenv("OPENROUTER_API_KEY", raising=False)
    env = tmp_path / "vazio.env"
    env.write_text("", encoding="utf-8")
    ambiente["monkeypatch"].setenv("DECUPAR_DOTENV", str(env))
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]))
    assert res["estado"] == "sem-chave" and "Ajustes" in res["motivo"]
    assert not (Path(ambiente["pasta"]) / "falas" / "resumo.json").exists()


def test_ia_fora_do_ar_falha_sem_gravar(ambiente, capsys):
    _usar(ambiente, Transporte(erro=400))
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]))
    assert res["estado"] == "falhou" and "erro 400" in res["motivo"]
    assert not (Path(ambiente["pasta"]) / "falas" / "resumo.json").exists()


def test_resposta_sem_nada_aproveitavel(ambiente, capsys):
    _usar(ambiente, Transporte(conteudo={"porArquivo": [{"arquivo": "A9", "titulo": "", "resumo": "x",
                                                          "topicos": [], "citacoes": []}],
                                         "porPessoa": [], "conjunto": {"resumo": "", "topicos": [],
                                                                       "citacoes": []}}))
    res, _ = _rodar(capsys, "--pasta", str(ambiente["pasta"]))
    assert res["estado"] == "falhou" and not (Path(ambiente["pasta"]) / "falas" / "resumo.json").exists()


def test_argumento_ruim_sai_com_zero(capsys):
    res, _ = _rodar(capsys, "--sem-pasta")
    assert res["estado"] == "falhou"


def test_roda_pelo_caminho_do_script_em_modo_seco(ambiente):
    env = dict(os.environ, PYTHONUTF8="1")
    r = subprocess.run([sys.executable, str(RAIZ / "brain" / "falas" / "resumir_falas_cli.py"),
                        "--pasta", str(ambiente["pasta"]), "--seco"], capture_output=True, text=True,
                       encoding="utf-8", env=env, timeout=120)
    assert r.returncode == 0
    res = json.loads(r.stdout.strip().splitlines()[-1][len("RESUMO "):])
    assert res["estado"] == "seco" and res["trechos"] > 0
