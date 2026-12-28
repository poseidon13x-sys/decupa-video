# -*- coding: utf-8 -*-
"""Bancada da fala — `brain/bench/fala_bench.py`: congelar (só JSON, sha256,
origem intacta), gabarito em tempo da fonte a partir das CÓPIAS (sem nunca
ler o livro pelo produto), gabarito manual, comparar, asr e comparar-asr.

Fixtures sintéticas em `brain/tests/fixtures/falas/bench/` (gerador `_gerar.py`)."""
import hashlib
import itertools
import json
import os
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import pytest

from brain.bench import fala_bench as FB
from brain.falas import livro as LIVRO

RAIZ = Path(__file__).resolve().parents[2]
FIX = RAIZ / "brain" / "tests" / "fixtures" / "falas" / "bench"
ANTES = FIX / "captura_antes"
DEPOIS = FIX / "captura_depois"
A001 = "g:/bench ficticio/a001.mp4"
A002 = "g:/bench ficticio/a002.mp4"


def _sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def _ler(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


@pytest.fixture
def sem_livro_pelo_produto(monkeypatch):
    """Ler o livro pelo produto REGRAVA o livro: a bancada nunca pode fazê-lo."""
    def proibido(*_a, **_k):
        raise AssertionError("a bancada chamou o livro pelo produto")
    for nome in ("trechos", "trecho", "escolhidos", "manifesto_efetivo", "_carregar", "_transacao",
                 "_gravar", "publicar", "decidir", "sincronizar"):
        monkeypatch.setattr(LIVRO, nome, proibido)


def _projeto_do_dono(tmp_path):
    """Monta um projeto «vivo» no layout do painel a partir da fixture."""
    trabalho = tmp_path / "projeto" / "_decupar" / "proj-1"
    lote = tmp_path / "projeto" / "_decupar" / "lotes" / "lote-bench"
    (trabalho / "falas").mkdir(parents=True)
    shutil.copy(ANTES / "falas" / "livro.json", trabalho / "falas" / "livro.json")
    (trabalho / "falas" / "melhores.json").write_text('{"heuristica": {}}', encoding="utf-8")
    (trabalho / "falas" / "livro.json.bak").write_text("{}", encoding="utf-8")
    trd = lote / "analise_fala" / "transcripts"
    trd.mkdir(parents=True)
    for f in ("DECUPADO_FALA_manifest.json", "manifest_fala.json", "corrente.json"):
        shutil.copy(ANTES / "lote-bench" / f, lote / f)
    for f in os.listdir(ANTES / "lote-bench" / "transcripts"):
        shutil.copy(ANTES / "lote-bench" / "transcripts" / f, trd / f)
    (lote / "DECUPADO_FALA.xml").write_text("<xmeml/>", encoding="utf-8")
    aud = lote / "analise_fala" / "audio"
    aud.mkdir()
    (aud / "A001.wav").write_bytes(b"RIFF....WAVE")
    (lote / "sprites").mkdir()
    (lote / "sprites" / "x.jpg").write_bytes(b"\xff\xd8")
    return trabalho, lote


def _hashes(pasta):
    out = {}
    for raiz, _d, fs in os.walk(pasta):
        for f in fs:
            p = os.path.join(raiz, f)
            out[p] = (_sha(p), os.stat(p).st_mtime_ns)
    return out


# ================================================================ congelar
def test_congelar_copia_so_json_confere_sha_e_nao_toca_a_origem(tmp_path):
    trabalho, lote = _projeto_do_dono(tmp_path)
    antes = _hashes(tmp_path / "projeto")
    saida = tmp_path / "bench" / "antes"
    cap = FB.congelar(str(saida), str(trabalho), [str(lote)], rotulo="teste")
    assert _hashes(tmp_path / "projeto") == antes          # origem intacta (conteúdo e mtime)
    assert not any(p.endswith(".lock") for p in antes)     # nenhuma trava criada
    destinos = sorted(a["destino"] for a in cap["arquivos"])
    assert "falas/livro.json" in destinos and "falas/melhores.json" in destinos
    assert "lote-bench/DECUPADO_FALA_manifest.json" in destinos
    assert "lote-bench/corrente.json" in destinos and "lote-bench/manifest_fala.json" in destinos
    assert "lote-bench/transcripts/A001.transcript.json" in destinos
    assert "lote-bench/transcripts/A002.vad.json" in destinos
    assert all(d.endswith(".json") for d in destinos)      # nada de wav, xml, jpg, .bak
    for a in cap["arquivos"]:
        assert _sha(saida / a["destino"]) == a["sha256"] == _sha(a["origem"])
    assert _ler(saida / "captura.json")["origemIntacta"] is True
    assert FB.conferir_captura(str(saida))["ok"] is True
    (saida / "falas" / "livro.json").write_text("{}", encoding="utf-8")
    assert FB.conferir_captura(str(saida))["erros"][0]["erro"] == "sha256 diferente"


def test_congelar_recusa_sobrescrever_e_saida_dentro_da_origem(tmp_path):
    trabalho, lote = _projeto_do_dono(tmp_path)
    saida = tmp_path / "bench"
    saida.mkdir()
    (saida / "x.txt").write_text("x", encoding="utf-8")
    with pytest.raises(FB.ErroBancada):
        FB.congelar(str(saida), str(trabalho), [str(lote)])
    with pytest.raises(FB.ErroBancada):
        FB.congelar(str(lote / "copia"), str(trabalho), [str(lote)])
    assert not (lote / "copia").exists()


def test_congelar_espera_a_trava_do_painel_e_desiste_sem_mexer(tmp_path):
    trabalho, lote = _projeto_do_dono(tmp_path)
    trava = trabalho / "falas" / "livro.json.lock"
    trava.write_text("", encoding="utf-8")
    with pytest.raises(FB.ErroBancada, match="trava"):
        FB.congelar(str(tmp_path / "bench"), str(trabalho), [str(lote)], tentativas=2, espera_s=0)
    assert trava.exists()  # a trava é do painel: a bancada não apaga


def test_congelar_pela_cli(tmp_path):
    trabalho, lote = _projeto_do_dono(tmp_path)
    saida = tmp_path / "bench"
    r = subprocess.run([sys.executable, str(RAIZ / "brain" / "bench" / "fala_bench.py"), "congelar",
                        "--livro", str(trabalho), "--lote", str(lote), "--saida", str(saida)],
                       capture_output=True, text=True, encoding="utf-8", cwd=str(tmp_path))
    assert r.returncode == 0, r.stderr
    resumo = json.loads(r.stdout.strip().splitlines()[-1][len("RESUMO "):])
    assert resumo["ok"] is True and resumo["arquivos"] == len(_ler(saida / "captura.json")["arquivos"])


# ================================================================ gabarito
def test_classificar_riscadas_por_classe():
    def ws(frase, fora):
        return [{"word": w, "start": i * 0.4, "end": i * 0.4 + 0.3, "fora": i in fora}
                for i, w in enumerate(frase.split(" "))]
    c = FB.classificar_riscadas(ws("Então eu acho que foi é muito bom né", {0, 5, 8}))
    assert c[0][0] == "marcador" and c[5][0] == "vicio" and c[8][0] == "marcador"
    c = FB.classificar_riscadas(ws("A gente fo a gente foi", {0, 1, 2}))
    assert {v[0] for v in c.values()} == {"falso_comeco"}
    c = FB.classificar_riscadas(ws("eu fui eu fui ao show", {0, 1}))
    assert {v[0] for v in c.values()} == {"repeticao"}
    c = FB.classificar_riscadas(ws("eu trabalho com a logística eu trabalho com logística há dez anos",
                                   {0, 1, 2, 3, 4}))
    assert {v[0] for v in c.values()} == {"retake_interno"}
    c = FB.classificar_riscadas(ws("é lindo lindo e a comida também", {2, 6}))
    assert c[2][0] == "repeticao" and c[6][0] == "edicao"
    c = FB.classificar_riscadas(ws("o produ produto novo", {1}))
    assert c[1][0] == "falso_comeco"
    c = FB.classificar_riscadas(ws("foi É... muito bom", {1}))
    assert c[1][0] == "vicio"


def test_gabarito_em_tempo_da_fonte_a_partir_das_copias(sem_livro_pelo_produto):
    antes = _hashes(ANTES)
    auto = FB.extrair_gabarito(str(ANTES))
    assert _hashes(ANTES) == antes
    assert auto["tipo"] == "gabarito_fala_auto" and auto["resumo"]["trechos"] == 7
    assert set(auto["fontes"]) == {A001, A002}
    por_classe = auto["resumo"]["porClasse"]
    assert por_classe == {"vicio": 1, "marcador": 2, "repeticao": 1, "falso_comeco": 3,
                          "retake_interno": 5, "edicao": 1}
    man = _ler(ANTES / "lote-bench" / "DECUPADO_FALA_manifest.json")
    e = next(f for f in auto["fora"] if f["word"] == "é")
    w = man["takes"][0]["palavras"][7]
    assert (e["fonte"], e["start"], e["end"]) == (A001, w["start"], w["end"])
    assert e["meio"] == pytest.approx((w["start"] + w["end"]) / 2)
    assert e["classe"] == "vicio" and e["classeAuto"] is True
    # escolhidos na ordem do dono, em tempo da fonte
    assert [(x["fonte"], x["in"], x["ordem"]) for x in auto["escolhidos"]] == [
        (A001, 12.0, 1), (A001, 1.0, 2), (A002, 0.5, 3)]
    # retake do motor com ★ = confirmado, melhor = a versão marcada
    assert len(auto["retakes"]) == 1
    g = auto["retakes"][0]
    assert g["confirmado"] and (g["melhor"]["fonte"], g["melhor"]["in"]) == (A001, 12.0)
    # lixo que o dono usou = contestado
    assert [(x["in"], x["motivos"]) for x in auto["lixoContestado"]] == [(12.0, ["escolhido", "estrela"])]
    assert len(auto["revisados"]) == 5
    assert auto["pausasCortadas"] == [{"fonte": A002, "arquivo": "A002.MP4", "start": 6.2, "end": 6.4,
                                       "trechoIdAntes": auto["trechos"][4]["trechoIdAntes"]}]
    tipos = sorted(p["tipo"] for p in auto["pendencias"])
    assert tipos == ["decisao_sem_trecho", "estrela_sem_grupo", "orfa", "riscada_nao_encontrada"]


def test_gabarito_da_captura_congelada_igual_ao_da_fixture(tmp_path, sem_livro_pelo_produto):
    trabalho, lote = _projeto_do_dono(tmp_path)
    saida = tmp_path / "bench"
    FB.congelar(str(saida), str(trabalho), [str(lote)])
    a, b = FB.extrair_gabarito(str(saida)), FB.extrair_gabarito(str(ANTES))
    for chave in ("fora", "escolhidos", "retakes", "lixoContestado", "revisados", "resumo"):
        assert a[chave] == b[chave], chave
    assert a["captura"]["capturadoEm"]


def test_gabarito_efetivo_aplica_o_manual():
    auto = FB.extrair_gabarito(str(ANTES))
    gab = FB.gabarito_efetivo(auto, _ler(FIX / "gabarito.json"))
    assert gab["avisos"] == []
    tambem = next(f for f in gab["fora"] if f["word"] == "também")
    assert tambem["classe"] == "marcador" and tambem["classeAuto"] is False
    ee = next(f for f in gab["fora"] if f["word"] == "éé")
    assert ee["fonte"] == A002 and ee["classe"] == "vicio"
    assert [(i["fonte"], i["in"], i["out"]) for i in gab["intervalosVicio"]] == [(A002, 6.0, 6.3)]
    assert [m["word"] for m in gab["mantidas"]] == ["muito"]
    assert len(gab["retakes"]) == 2 and gab["retakes"][1]["melhor"]["fonte"] == A002
    assert [x["in"] for x in gab["lixoContestado"]] == [12.0, 15.0]
    assert (A002, 18.0) in [(r["fonte"], r["in"]) for r in gab["revisados"]]
    assert [s["tipo"] for s in gab["sintomas"]] == ["sintoma"]


def test_gabarito_manual_remover_e_versao_errada():
    auto = FB.extrair_gabarito(str(ANTES))
    entao = next(f for f in auto["fora"] if f["word"] == "Então")
    manual = {"correcoes": [{"arquivo": "A001", "start": entao["start"], "remover": True},
                            {"arquivo": "A001.MP4", "start": 99.0, "classe": "nada"}],
              "casos": [{"tipo": "versao_errada", "membros": [{"arquivo": "A001.MP4", "in": 7.0, "out": 11.0}],
                         "melhor": {"arquivo": "A001.MP4", "in": 7.0, "out": 11.0}},
                        {"tipo": "inventado"}]}
    gab = FB.gabarito_efetivo(auto, manual)
    assert "Então" not in [f["word"] for f in gab["fora"]] and gab["mantidas"][0]["word"] == "Então"
    assert len(gab["retakes"]) == 1 and gab["retakes"][0]["melhor"]["in"] == 7.0
    assert len(gab["avisos"]) == 2


def test_cli_gabarito_nao_sobrescreve_o_manual_e_gera_para_rotular(tmp_path):
    saida = tmp_path / "gab"
    md = tmp_path / "para-rotular.md"
    cmd = [sys.executable, str(RAIZ / "brain" / "bench" / "fala_bench.py"), "gabarito",
           "--captura", str(ANTES), "--saida", str(saida), "--para-rotular", str(md), "--rotulo-lote", "Bench · fila"]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, r.stderr
    assert json.loads(r.stdout.strip().splitlines()[-1][7:])["gabaritoManualCriado"] is True
    manual = _ler(saida / "gabarito.json")
    assert manual["casos"] == [] and set(manual["notaQualitativa"]) == {"antes", "depois"}
    (saida / "gabarito.json").write_text(json.dumps({"casos": [{"tipo": "sintoma"}]}), encoding="utf-8")
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
    assert json.loads(r.stdout.strip().splitlines()[-1][7:])["gabaritoManualCriado"] is False
    assert _ler(saida / "gabarito.json") == {"casos": [{"tipo": "sintoma"}]}
    texto = md.read_text(encoding="utf-8")
    assert "«Bench · fila»" in texto and "★ na melhor versão" in texto and "terminei" in texto
    assert "**A001.MP4** 0:12 → 0:16 (4,0 s, pilha lixo)" in texto
    # sem texto de fala no roteiro (vai para o git): só arquivo e minuto
    for fala in ("a gente", "logística", "espaço", "gravando"):
        assert fala not in texto


def _trechos_amostra():
    trechos = []
    for f in range(4):
        for k in range(6):
            trechos.append({"fonte": "g:/x/c%d.mp4" % f, "arquivo": "C%d.MP4" % f, "in": 10.0 * k,
                            "out": 10.0 * k + 2 + k, "pilhaMotor": "ouro" if k < 4 else "lixo",
                            "trechoIdAntes": "%d.%d" % (f, k), "nPalavras": 5})
    return trechos


def test_amostra_para_rotular_espalha_ouro_e_pega_o_lixo_mais_longo():
    trechos = _trechos_amostra()
    fontes = {"g:/x/c%d.mp4" % f: {"arquivo": "C%d.MP4" % f, "src": "C%d" % f} for f in range(4)}
    grupos = [{"membros": [trechos[6 * f], trechos[6 * f + 1]]} for f in range(4)]
    grupos += [{"membros": [trechos[2]]}]                                # grupo de 1: não é repetição
    auto = {"trechos": trechos, "retakes": grupos, "fontes": fontes}
    a = FB.amostra_para_rotular(auto, n_grupos=3)
    assert len(a["grupos"]) == 3 and len(a["extras"]) == 1
    assert len(a["ouro"]) == 8 and len(a["lixo"]) == 5
    nos_grupos = {m["trechoIdAntes"] for g in grupos[:4] for m in g["membros"]}
    assert not nos_grupos & {t["trechoIdAntes"] for t in a["ouro"]}
    assert len({t["arquivo"] for t in a["ouro"]}) == 4
    assert {t["trechoIdAntes"] for t in a["lixo"]} >= {"0.5", "1.5", "2.5", "3.5"}   # o mais longo de cada
    # famílias à mão entram primeiro e cobrem o grupo do motor que já contêm
    familias = [{"nota": "atravessa arquivos", "membros": [
        {"arquivo": "C0.MP4", "in": 0, "out": 2}, {"arquivo": "C0.MP4", "in": 10, "out": 13},
        {"arquivo": "C1.MP4", "in": 20, "out": 24}]},
        {"extra": True, "membros": [{"arquivo": "C3", "in": 0.5, "out": 1.5, "parcial": True},
                                    {"arquivo": "C3", "in": 99, "out": 100}]}]
    a = FB.amostra_para_rotular(auto, familias=familias)
    assert a["grupos"][0]["nota"] == "atravessa arquivos"
    assert [m["trechoIdAntes"] for m in a["grupos"][0]["membros"]] == ["0.0", "0.1", "1.2"]
    assert len(a["grupos"]) == 4                                         # 1 família + 3 do motor (C0 coberto)
    extra = a["extras"][0]["membros"]
    assert (extra[0]["trechoIdAntes"], extra[0]["in"], extra[0]["out"]) == ("3.0", 0.5, 1.5)
    assert extra[1]["pilhaMotor"] == "?"                                 # intervalo sem trecho
    md = FB.texto_para_rotular(auto, a)
    assert "**Grupo 1** (3 trechos, em 2 arquivos)" in md and "Se sobrar tempo" in md


# ================================================================ comparar
def test_comparar_depois_contra_o_gabarito(tmp_path):
    gab_dir = tmp_path / "gab"
    gab_dir.mkdir()
    FB._gravar_json(str(gab_dir / "gabarito.auto.json"), FB.extrair_gabarito(str(ANTES)))
    shutil.copy(FIX / "gabarito.json", gab_dir / "gabarito.json")
    res = FB.comparar(str(gab_dir), [("A0", str(ANTES)), ("A3", str(DEPOIS))], str(tmp_path / "res"),
                      termos=("logística", "ACME"))
    a3, a0 = res["celulas"]["A3"], res["celulas"]["A0"]
    # corte: 12 acertos, 1 perigoso («muito»), 2 que faltaram («né» mantido, «também»)
    assert (a3["corte"]["tp"], a3["corte"]["fp"], a3["corte"]["fn"]) == (12, 1, 2)
    assert a3["corte"]["precisao"] == pytest.approx(12 / 13)
    assert a3["perigosos_por_100"] == pytest.approx(100 / 13) and a3["perigosos_explicitos"] == 1
    assert a3["corte_por_classe"]["vicio"]["recall"] == 1.0
    assert a3["corte_por_classe"]["marcador"]["recall"] == pytest.approx(1 / 3)
    assert a3["corte_por_classe"]["retake_interno"]["recall"] == 0.0
    assert a3["cortes_em_silencio"] == 1.0
    assert a3["vicios_invisiveis"] == {"total": 1, "motor_enxerga": 1, "motor_marca": 1}
    # retakes: o grupo do motor fora da zona revisada não conta como erro
    assert (a3["retakes"]["tp"], a3["retakes"]["fp"], a3["retakes"]["fn"]) == (1, 0, 1)
    assert a3["melhor_versao"] == 0.5 and a0["melhor_versao"] == 0.0
    assert a3["ranking"]["motor"]["r_precision"] == 1.0
    assert a0["ranking"]["base_ouro_cronologico"]["r_precision"] == pytest.approx(2 / 3)
    assert a3["lixo_contestado"] == 1 and a0["lixo_contestado"] == 2
    assert a3["palavras_perdidas"] == 1 and a0["palavras_perdidas"] == 0
    assert a3["falantes"] == 2 and a0["falantes"] == 0
    assert a3["termos"] == {"logística": 2, "ACME": 0}
    assert a3["tempo_s"] == 300.0 and a0["tempo_s"] == 2430.0
    assert a3["custo_usd"] == 0.05 and a0["custo_usd"] is None
    assert a3["metas"]["corte_precisao"]["passou"] is False and a3["metas"]["tempo_s"]["passou"] is True
    assert a0["corte"]["recall"] == pytest.approx(1 / 14)
    assert (tmp_path / "res" / "resultado.json").exists()
    md = (tmp_path / "res" / "resultado.md").read_text(encoding="utf-8")
    assert "| corte_precisao | >= 95,0 % | 100,0 % ✔ | 92,3 % ✘ |" in md


def test_comparar_sem_revisados_nao_inventa_numero(tmp_path):
    auto = FB.extrair_gabarito(str(ANTES))
    auto["revisados"], auto["retakes"], auto["escolhidos"] = [], [], []
    gab = FB.gabarito_efetivo(auto, {})
    r = FB.comparar_celula(gab, FB.carregar_celula(str(DEPOIS)))
    assert r["corte"]["precisao"] is None and r["retakes"]["f1"] is None and r["ranking"] is None
    assert len(r["avisos"]) == 3
    assert r["metas"]["corte_precisao"]["passou"] is None


def test_cortes_em_silencio_pega_corte_grudado():
    base = {"fonte": "a", "take": 0}
    ps = [dict(base, start=0.0, end=0.3, corte=False, pos=0),
          dict(base, start=0.3, end=0.6, corte=True, pos=1),     # grudado na anterior
          dict(base, start=0.8, end=1.0, corte=False, pos=2),
          dict(base, start=1.2, end=1.4, corte=True, pos=3)]     # última do take
    assert FB._cortes_em_silencio(ps) == (0.5, 2)


def test_cli_comparar_imprime_tabela_e_resumo(tmp_path):
    gab_dir = tmp_path / "gab"
    gab_dir.mkdir()
    FB._gravar_json(str(gab_dir / "gabarito.auto.json"), FB.extrair_gabarito(str(ANTES)))
    r = subprocess.run([sys.executable, str(RAIZ / "brain" / "bench" / "fala_bench.py"), "comparar",
                        "--gabarito", str(gab_dir), "--celula", "A3=" + str(DEPOIS)],
                       capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, r.stderr
    assert "| métrica | meta | A3 |" in r.stdout
    assert json.loads(r.stdout.strip().splitlines()[-1][7:])["ok"] is True
    r = subprocess.run([sys.executable, str(RAIZ / "brain" / "bench" / "fala_bench.py"), "comparar",
                        "--gabarito", str(tmp_path / "nada"), "--celula", "A3=" + str(DEPOIS)],
                       capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 2 and '"ok": false' in r.stdout


# ===================================================================== asr
def _wav(p, segundos=1.0):
    with wave.open(str(p), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x00" * int(16000 * segundos))


def _motor_falso(chamadas, usd=0.0):
    def motor(wavs, cfg, keyterms, modelo):
        chamadas.append((cfg["motor"], [a for a, _p in wavs], list(keyterms)))
        for aid, _p in wavs:
            yield aid, {"segmentos": [{"start": 0.0, "end": 0.5, "text": "éé né ACME",
                                       "words": [{"word": "éé", "start": 0.0, "end": 0.1},
                                                 {"word": "né", "start": 0.2, "end": 0.3},
                                                 {"word": "ACME", "start": 0.35, "end": 0.5}]}]}, usd
    return motor


def test_asr_trava_gpu_e_nuvem_sem_autorizacao(tmp_path):
    aud = tmp_path / "audio"
    aud.mkdir()
    _wav(aud / "A001.wav")
    chamadas = []
    med = FB.rodar_asr(str(aud), str(tmp_path / "asr"), ["whisperx-gpu-fp16", "eleven-v2", "nao-existe"],
                       motores={"whisperx": _motor_falso(chamadas), "eleven": _motor_falso(chamadas)})
    assert chamadas == []
    assert "--confirmo-gpu" in med["whisperx-gpu-fp16"]["erros"][0]
    assert "--consentimento-nuvem" in med["eleven-v2"]["erros"][0]
    assert "desconhecida" in med["nao-existe"]["erros"][0]
    assert not (tmp_path / "asr" / "eleven-v2" / "transcripts").exists()


def test_asr_mede_e_registra_custo(tmp_path):
    aud = tmp_path / "audio"
    aud.mkdir()
    _wav(aud / "A001.wav", 2.0)
    _wav(aud / "A002.wav", 1.0)
    (aud / "nota.txt").write_text("x", encoding="utf-8")
    chamadas, custos = [], []
    med = FB.rodar_asr(str(aud), str(tmp_path / "asr"), ["whisperx-gpu-int8f16", "eleven-v2"],
                       confirmo_gpu=True, consentimento_nuvem=True, keyterms=["ACME"],
                       motores={"whisperx": _motor_falso(chamadas), "eleven": _motor_falso(chamadas, 0.01)},
                       amostrar_vram=False, registrar_custo=lambda *a, **k: custos.append((a, k)))
    assert [c[0] for c in chamadas] == ["whisperx", "eleven"] and chamadas[0][1] == ["A001", "A002"]
    assert chamadas[1][2] == ["ACME"]
    e = med["eleven-v2"]
    assert e["arquivos"] == 2 and e["erros"] == [] and e["dur_audio_s"] == 3.0
    assert e["usd"] == pytest.approx(0.02) and e["x_tempo_real"] > 0
    assert med["whisperx-gpu-int8f16"]["compute"] == "int8_float16"
    assert custos[0][0][:3] == ("bancada_fala", "elevenlabs/scribe_v2", "usd")
    assert custos[0][1]["projeto"] == "bench-fala-eleven-v2" and custos[0][1]["estimado"] is True
    assert len(custos) == 1
    assert (tmp_path / "asr" / "eleven-v2" / "transcripts" / "A002.transcript.json").exists()
    assert _ler(tmp_path / "asr" / "eleven-v2" / "medicao.json")["arquivos"] == 2
    assert sorted(os.listdir(aud)) == ["A001.wav", "A002.wav", "nota.txt"]   # áudio só lido


def test_asr_motor_indisponivel_vira_erro_da_celula(tmp_path):
    aud = tmp_path / "audio"
    aud.mkdir()
    _wav(aud / "A001.wav")

    def indisponivel(wavs, cfg, keyterms, modelo):
        raise FB.MotorIndisponivel("asr_eleven.py ainda não existe (F1a)")
        yield  # pragma: no cover

    med = FB.rodar_asr(str(aud), str(tmp_path / "asr"), ["eleven-v2"], consentimento_nuvem=True,
                       motores={"eleven": indisponivel})
    assert med["eleven-v2"]["erros"] == ["asr_eleven.py ainda não existe (F1a)"]
    assert med["eleven-v2"]["arquivos"] == 0 and med["eleven-v2"]["x_tempo_real"] is None


def test_amostrador_de_vram_guarda_o_pico():
    leituras = itertools.chain([2360.0, 5000.0, 7100.0, 4000.0], itertools.repeat(3000.0))
    with FB.AmostradorVram(intervalo_s=0.001, ler=lambda: next(leituras)) as v:
        import time
        time.sleep(0.05)
    assert v.base == 2360.0 and v.pico == 7100.0


# ============================================================ comparar-asr
def _celula_asr(pasta, textos, medicao=None, eventos=0):
    trd = pasta / "transcripts"
    trd.mkdir(parents=True)
    for aid, palavras in textos.items():
        ws = [{"word": w, "start": s, "end": e} for w, s, e in palavras]
        FB._gravar_json(str(trd / (aid + ".transcript.json")),
                        {"segmentos": [{"start": ws[0]["start"], "end": ws[-1]["end"],
                                        "text": " ".join(w["word"] for w in ws), "words": ws}],
                         "eventos": [{"tipo": "riso"}] * eventos})
    if medicao:
        FB._gravar_json(str(pasta / "medicao.json"), medicao)
    return pasta


def test_comparar_asr_wer_muletas_lacunas_termos_e_vicios_visiveis(tmp_path):
    ref = _celula_asr(tmp_path / "whisperx", {
        "A002": [("eu", 6.45, 6.75), ("trabalho", 6.87, 7.17), ("com", 7.29, 7.59), ("ACMI", 7.71, 8.0)]},
        medicao={"tempo_s": 60.0, "x_tempo_real": 0.5, "vram_pico_mb": 4100.0, "usd": 0.0, "erros": []})
    alt = _celula_asr(tmp_path / "eleven", {
        "A002": [("éé", 6.0, 6.35), ("eu", 6.45, 6.75), ("trabalho", 6.87, 7.17), ("com", 7.29, 7.59),
                 ("ACME", 7.71, 8.0)]},
        medicao={"tempo_s": 6.0, "x_tempo_real": 5.0, "usd": 0.02, "erros": []}, eventos=2)
    vad = tmp_path / "vad"
    vad.mkdir()
    FB._gravar_json(str(vad / "A002.vad.json"), {"dur_s": 8.0, "fala": [[5.9, 8.0]]})
    gab_dir = tmp_path / "gab"
    gab_dir.mkdir()
    FB._gravar_json(str(gab_dir / "gabarito.auto.json"), FB.extrair_gabarito(str(ANTES)))
    shutil.copy(FIX / "gabarito.json", gab_dir / "gabarito.json")
    res = FB.comparar_asr([("whisperx", str(ref)), ("eleven", str(alt))], str(tmp_path / "out"),
                          pasta_vad=str(vad), pasta_gabarito=str(gab_dir), termos=("ACME",))
    w, e = res["celulas"]["whisperx"], res["celulas"]["eleven"]
    assert res["referencia"] == "whisperx" and w["wer_vs_referencia"] is None
    assert e["wer_vs_referencia"] == pytest.approx(2 / 4)       # 1 inserção + 1 troca
    assert w["palavras"] == 4 and e["palavras"] == 5 and e["com_tempo"] == 1.0
    assert e["muletas_por_100"] == pytest.approx(20.0) and w["muletas_por_100"] == 0.0
    assert e["eventos"] == 2 and e["termos"] == {"ACME": 1} and w["termos"] == {"ACME": 0}
    assert w["lacunas_com_voz"] == 1 and e["lacunas_com_voz"] == 0   # o «éé» que o whisper não escreveu
    assert e["vicios_visiveis"] > w["vicios_visiveis"]
    assert e["tempo_s"] == 6.0 and w["vram_pico_mb"] == 4100.0
    assert (tmp_path / "out" / "resultado-asr.json").exists()


# ============================================================== repositório
def test_fixtures_da_bancada_sao_sinteticas():
    for raiz, _d, fs in os.walk(FIX):
        for f in fs:
            if f.endswith(".json"):
                texto = (Path(raiz) / f).read_text(encoding="utf-8")
                assert "K:/" not in texto and not _tem_nome_do_cliente(texto)  # nada do cliente real
                for chave in ("originais", "original", "manifesto"):
                    for valor in _valores(json.loads(texto), chave):
                        assert str(valor).startswith("G:/"), (f, valor)


# sha256 do nome da empresa cliente em maiúsculas: o guarda não versiona o nome
_CLIENTE_SHA256 = "db208576b8db8dad47348ac04a34dbdfe7ed24d8308fcebfe8efa8e537a75af0"
_CLIENTE_LEN = 5


def _tem_nome_do_cliente(texto):
    alto = texto.upper()
    return any(hashlib.sha256(alto[i:i + _CLIENTE_LEN].encode("utf-8")).hexdigest() == _CLIENTE_SHA256
               for i in range(len(alto) - _CLIENTE_LEN + 1))


def _valores(dado, chave):
    if isinstance(dado, dict):
        for k, v in dado.items():
            if k == chave:
                if isinstance(v, dict):
                    for x in v.values():
                        yield x
                elif isinstance(v, str):
                    yield v
            else:
                for x in _valores(v, chave):
                    yield x
    elif isinstance(dado, list):
        for v in dado:
            for x in _valores(v, chave):
                yield x


def test_motor_eleven_usa_o_contrato_da_f1a_e_apaga_na_eleven(monkeypatch, tmp_path):
    import types
    chamadas = []
    falso = types.ModuleType("brain.narrativa.asr_eleven")
    falso.obter_chave = lambda: "chave-falsa"
    falso.parametros = lambda termos, idioma="pt", diarizar=True, eventos=True: (
        chamadas.append(("parametros", list(termos), idioma, diarizar, eventos)) or {"model_id": "scribe_v2"})
    falso.transcrever_arquivo = lambda caminho, chave, params: (
        chamadas.append(("transcrever", os.path.basename(caminho), chave)) or {"transcription_id": "tx1"})
    falso.para_transcript = lambda bruto: {"fonte": "eleven", "dur_s": 3600.0, "segmentos": [],
                                           "transcription_id": bruto["transcription_id"]}
    falso.custo_usd = lambda dur, termos: 0.27 if termos else 0.22
    falso.apagar = lambda tid, chave=None: chamadas.append(("apagar", tid)) or True
    import brain.narrativa as pacote
    monkeypatch.setitem(sys.modules, "brain.narrativa.asr_eleven", falso)
    monkeypatch.setattr(pacote, "asr_eleven", falso, raising=False)
    saida = list(FB._motor_eleven([("A001", str(tmp_path / "A001.wav"))], FB.CELULAS_ASR["eleven-v2"], ["ACME"]))
    assert saida == [("A001", {"fonte": "eleven", "dur_s": 3600.0, "segmentos": [], "transcription_id": "tx1"},
                      0.27)]
    assert chamadas == [("parametros", ["ACME"], "pt", True, True), ("transcrever", "A001.wav", "chave-falsa"),
                        ("apagar", "tx1")]
    falso.obter_chave = lambda: None
    with pytest.raises(FB.MotorIndisponivel, match="ELEVENLABS_API_KEY"):
        list(FB._motor_eleven([("A001", "x.wav")], FB.CELULAS_ASR["eleven-v2"], []))


def test_tempo_da_celula_sem_corrente_vem_do_tempos_json(tmp_path):
    # rodada avulsa (bancada «depois»): sem corrente.json e sem motor.tempo_s
    shutil.copytree(DEPOIS, tmp_path / "depois", dirs_exist_ok=True)
    for c in (tmp_path / "depois").rglob("corrente.json"):
        c.unlink()
    lotes = [Path(p).parent for p in (tmp_path / "depois").rglob(FB.MANIFESTO_FALA)]
    assert lotes, "a fixture tem manifesto"
    lote = lotes[0]
    assert FB.carregar_celula(str(tmp_path / "depois"))["tempo_s"] is None
    (lote / "analise_fala").mkdir(exist_ok=True)
    (lote / "analise_fala" / "tempos.json").write_text(
        json.dumps({"schema": 1, "etapas": {"transcricao": 29.3}, "total_s": 103.83}),
        encoding="utf-8")
    assert FB.carregar_celula(str(tmp_path / "depois"))["tempo_s"] == pytest.approx(103.83)
