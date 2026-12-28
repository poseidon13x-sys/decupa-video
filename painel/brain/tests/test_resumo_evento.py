# -*- coding: utf-8 -*-
"""Resumo do evento (aba Takes): LLM com chave, fallback local sem chave,
cache idempotente e CLI com JSON na última linha.

PORTADO NA FASE 8 (docs/mac/PLANO-DE-CORRECAO.md) de
legado-mac-funcional/brain/tests/test_resumo_evento.py.

O que mudou na reforma (`brain/resumo_evento.py` → `brain/resumo_evento_cli.py`):

  | legado                                   | reforma                                    |
  |------------------------------------------|--------------------------------------------|
  | `RE.gerar(mov)` (caminho do manifest)     | `CLI.executar(pasta)` (pasta do projeto)   |
  | `RE._key()` / `RE.urllib`                 | transporte injetável `chamar=`             |
  | cache `resumo_evento.json` ao lado do mov | `analise/resumo-evento.json` + `assinatura`|
  | resposta `{"fonte": "ia"/"local"}`        | `{"estado": "pronto"/"sem-chave"/...}`     |
  | `--mov <manifest>`; JSON cru no stdout    | `--pasta <projeto>`; linha `RESUMO {json}` |
  | fallback LOCAL sem chave / IA fora do ar  | **removido** — vira estado honesto         |

As duas provas que dependiam do fallback local ficam com `@pytest.mark.skip`:
a reforma trocou "escreve um resumo local honesto" por "diz que faltou chave /
que falhou", então elas testariam um recurso que não existe mais.
"""

import json
from pathlib import Path

import pytest

from brain import resumo_evento_cli as CLI


# ------------------------------------------------------------------ segurança

@pytest.fixture(autouse=True)
def _sem_rede(monkeypatch):
    """Nenhum teste deste arquivo pode abrir socket para a OpenRouter."""
    def _proibido(*a, **kw):
        raise AssertionError("teste tentou falar com a rede de verdade")
    monkeypatch.setattr(CLI.urllib.request, "urlopen", _proibido)


@pytest.fixture(autouse=True)
def _sem_ledger(monkeypatch):
    """Nem no custos.jsonl de verdade da raiz do repo."""
    registros = []
    monkeypatch.setattr(CLI.custos, "registrar",
                        lambda *a, **kw: registros.append((a, kw)) or True)
    return registros


# ------------------------------------------------------------------ fixtures

def _manifesto(tmp_path, n=3):
    """Pasta de projeto com N takes decupados (o `mov` do legado virou pasta)."""
    pasta = tmp_path / "proj"
    pasta.mkdir(exist_ok=True)
    takes = []
    for i in range(n):
        takes.append({"src": "T%d.mov" % i, "fonteId": "T%d" % i,
                      "orig": "T%d" % i, "in": 0.0, "out": 10.0,
                      "score": 0.9, "pilha": "ouro", "local": "igreja",
                      "sujeito": "noiva", "tema": "pessoas", "gente": "1",
                      "cena": "cerimonia", "cena_uid": "cerimonia@T%d" % i,
                      "mov_tags": ["suave"]})
    man = {"sequencia": {"fps": 30}, "acervo_nome": "Casamento",
           "takes": takes, "lixo": [{"src": "lixo.mov"}],
           "originais": {}, "proxies": {}}
    (pasta / "DECUPADO_OURO_manifest.json").write_text(
        json.dumps(man, ensure_ascii=False), encoding="utf-8")
    (pasta / "vibe_projeto.json").write_text(json.dumps({
        "versao": 1,
        "decupagens": {"movimento": "DECUPADO_OURO_manifest.json"},
    }, ensure_ascii=False), encoding="utf-8")
    return str(pasta)


def _resposta_llm(texto="Casamento em igreja com recepção; a noiva é o centro."):
    """O que o transporte injetado devolve — o formato de `_chamar_llm`."""
    corpo = {"visao_geral": texto,
             "blocos": [{"titulo": "Cerimônia", "quando": "16:00–17:00",
                         "itens": [{"texto": "A noiva entra na igreja",
                                    "refs": ["T1"]}]}],
             "momentos_fortes": [{"texto": "A entrada da noiva",
                                  "refs": ["T1"]}]}
    return json.dumps(corpo, ensure_ascii=False)


class _LLM(object):
    def __init__(self, *respostas, **kw):
        self.respostas = list(respostas) or [_resposta_llm()]
        self.custo = kw.get("custo", 0.001)
        self.chamadas = []

    def __call__(self, **kw):
        self.chamadas.append(kw)
        i = min(len(self.chamadas) - 1, len(self.respostas) - 1)
        return {"texto": self.respostas[i], "custo": self.custo,
                "estimado": False}


def _cache(pasta):
    return json.loads((Path(pasta) / "analise" / CLI.NOME_JSON)
                      .read_text(encoding="utf-8"))


# --------------------------------------------------------------------- provas

@pytest.mark.skip(reason="recurso removido na reforma — decisão pendente, "
                         "ver docs/mac/BUGS-MAC.md: o fallback «resumo local "
                         "honesto sem chave» saiu; hoje o CLI devolve "
                         "estado='sem-chave' e não escreve resumo nenhum")
def test_sem_chave_ca_em_resumo_local_honesto(tmp_path):
    pasta = _manifesto(tmp_path)
    out = CLI.executar(pasta)
    assert out["fonte"] == "local"
    assert "3 takes" in out["texto"]
    assert "igreja" in out["texto"]
    assert out["n_takes"] == 3


def test_cache_idempotente_nao_regera(tmp_path):
    """A prova do legado, na moeda nova: mesmo material = mesma `assinatura` =
    nenhuma chamada nova; `--forcar` ignora o cache."""
    pasta = _manifesto(tmp_path)
    llm = _LLM()
    primeiro = CLI.executar(pasta, chamar=llm)
    assert primeiro["estado"] == "pronto"
    gastas = len(llm.chamadas)
    assert gastas >= 1

    segundo = CLI.executar(pasta, chamar=llm)
    assert segundo["reaproveitado"] is True, "cache com mesmo material não regenera"
    assert len(llm.chamadas) == gastas, "cache com mesmo N não regenera"
    assert segundo["md"] == primeiro["md"]

    forcar = CLI.executar(pasta, chamar=llm, forcar=True)
    assert len(llm.chamadas) > gastas, "--forcar ignora o cache"
    assert forcar["estado"] == "pronto"
    assert not forcar.get("reaproveitado")


def test_com_chave_usa_o_llm_e_grava_cache(tmp_path, _sem_ledger):
    pasta = _manifesto(tmp_path)
    llm = _LLM(_resposta_llm())
    out = CLI.executar(pasta, chamar=llm)

    assert out["estado"] == "pronto"
    assert llm.chamadas, "com transporte disponível o resumo tem que passar pela IA"
    assert llm.chamadas[0]["modelo"] == CLI.MODELO_PADRAO
    assert "Casamento" in out["md"]
    assert _cache(pasta)["md"] == out["md"]
    assert _sem_ledger and _sem_ledger[0][0][0] == "resumo_evento"


@pytest.mark.skip(reason="recurso removido na reforma — decisão pendente, "
                         "ver docs/mac/BUGS-MAC.md: sem o fallback local, IA "
                         "fora do ar devolve estado='falhou' com motivo leigo "
                         "em vez de escrever um resumo local")
def test_llm_fora_do_ar_ca_no_local(tmp_path):
    pasta = _manifesto(tmp_path)

    def _cai(**kw):
        raise OSError("sem rede")

    out = CLI.executar(pasta, chamar=_cai)
    assert out["fonte"] == "local"


def test_sem_takes_nao_inventa_resumo(tmp_path):
    pasta = tmp_path / "proj"
    pasta.mkdir()
    (pasta / "DECUPADO_OURO_manifest.json").write_text(
        json.dumps({"takes": []}), encoding="utf-8")
    (pasta / "vibe_projeto.json").write_text(json.dumps({
        "versao": 1,
        "decupagens": {"movimento": "DECUPADO_OURO_manifest.json"},
    }), encoding="utf-8")

    out = CLI.executar(str(pasta), chamar=_LLM())
    assert out["estado"] == "sem-takes"
    assert not out.get("md")
    assert not (pasta / "analise" / CLI.NOME_MD).exists()


def test_cli_imprime_json_na_ultima_linha(tmp_path, capsys):
    """O painel lê a ÚLTIMA linha do stdout. Na reforma ela vem prefixada por
    `RESUMO ` (o resto do stdout é `PROGRESS k/n`)."""
    pasta = _manifesto(tmp_path)
    codigo = CLI.main(["--pasta", pasta, "--forcar"], chamar=_LLM())
    linhas = [l for l in capsys.readouterr().out.splitlines() if l.strip()]

    assert codigo == 0
    assert linhas[-1].startswith("RESUMO "), linhas[-1]
    ultima = json.loads(linhas[-1][len("RESUMO "):])
    assert ultima["takes_lidos"] == 3
    assert ultima["md"]
