# -*- coding: utf-8 -*-
"""FALAS — projeção do livro: transcrição ⊕ decisões = trecho efetivo (§5.2).
`trechos`, VAD lazy (espelho de fala.js::enriquecerComVad), runs pela regra
única (`roteiro_fala.runs_mantidos`), folga de in/out, pessoas, filtros e grupos."""
import json
import shutil
from pathlib import Path

from brain.falas import ids, livro

RAIZ = Path(__file__).resolve().parents[2]
FIX = RAIZ / "brain" / "tests" / "fixtures" / "falas"
C0001 = "G:/evento exemplo/1/C0001.MP4"
ABERTURA = "G:/evento exemplo/narra/ABERTURA.wav"


def _publicado(tmp_path):
    lote = tmp_path / "lotes" / "L1"
    (lote / "analise_fala" / "transcripts").mkdir(parents=True)
    shutil.copy(FIX / "manifesto_lote.json", lote / "DECUPADO_FALA_manifest.json")
    shutil.copy(FIX / "C0001.vad.json", lote / "analise_fala" / "transcripts" / "C0001.vad.json")
    livro.publicar(tmp_path, "lote", str(lote / "DECUPADO_FALA_manifest.json"), lote="L1", rotulo="fila")
    return lote


def test_trechos_tem_id_estavel_e_runs_sem_decisoes(tmp_path):
    _publicado(tmp_path)
    lista = livro.trechos(tmp_path)
    assert len(lista) == 6
    man = json.loads((FIX / "manifesto_lote.json").read_text(encoding="utf-8"))
    fontes = {"C0001": ids.fonte_id(C0001), "ABERTURA": ids.fonte_id(ABERTURA)}
    esperados = ids.ids_dos_takes(man["takes"], fontes)
    assert [t["id"] for t in lista] == esperados
    # dois «obrigado» na mesma fonte: .0 (in 60) e .1 (in 70)
    assert lista[3]["id"].endswith(".0") and lista[4]["id"].endswith(".1")
    assert lista[3]["id"].rsplit(".", 1)[0] == lista[4]["id"].rsplit(".", 1)[0]
    for t in lista:
        assert t["textoEfetivo"] == t["texto"]
        assert len(t["runs"]) == 1
        # sem corte o run é o BLOCO inteiro (handles), não a 1.ª/última palavra —
        # é o que a duração do livro conta e o que entra na timeline (A4, 26/08)
        assert abs(t["runs"][0]["in"] - t["in"]) < 1e-9 and abs(t["runs"][0]["out"] - t["out"]) < 1e-9
        assert abs((t["runs"][0]["out"] - t["runs"][0]["in"]) - t["duracaoAposCortes"]) < 1e-9
        assert abs(t["duracaoAposCortes"] - t["duracao"]) < 1e-9
        assert t["entradaId"] == "lote:L1" and t["estado"] == "ok" and t["rotulo"] == "fila"
        assert t["decisao"] == {}
    assert lista[5]["midia"] == "audio" and lista[0]["midia"] == "video"
    assert lista[5]["arquivo"] == "ABERTURA.wav"
    for chave in ("id", "entradaId", "fonteId", "src", "original", "arquivo", "midia", "in", "out",
                  "duracao", "duracaoAposCortes", "texto", "textoEfetivo", "palavras", "pausas", "runs",
                  "pilha", "grupo", "falante", "pessoaId", "pessoa", "audioId", "previewIn", "previewOut",
                  "sprite", "escolhido", "favorito", "ordem", "folgaIn", "folgaOut", "estado", "score",
                  "motivo", "scoreFonte"):
        assert chave in lista[0], chave


def test_take_sem_pausas_ganha_o_vad_lazy_em_coordenadas_da_fonte(tmp_path):
    _publicado(tmp_path)
    t2 = livro.trechos(tmp_path)[2]
    # micro fica de fora; vão fora da janela do take idem
    assert [(p["start"], p["end"], p["classe"]) for p in t2["pausas"]] == [
        (45.0, 45.6, "respiro"), (48.0, 49.5, "pausa_longa")]
    assert all(p["cortada"] is False for p in t2["pausas"])
    assert abs(t2["pausas"][0]["dur"] - 0.6) < 1e-9


def test_pausas_do_vad_espelha_o_js():
    take = {"src": "A", "audio_id": "audio-A", "in": 101, "out": 112, "preview_in": 1, "preview_out": 12}
    vad = {"vaos": [{"start": .999, "end": 2, "classe": "respiro"},
                    {"start": 3, "end": 4, "classe": "micro"},
                    {"start": 10, "end": 12.001, "classe": "pausa_longa"},
                    {"start": .9989, "end": 1.5, "classe": "respiro"}]}
    assert livro._pausas_do_vad(take, vad) == [
        {"start": 100.999, "end": 102, "dur": 1.001, "classe": "respiro", "cortada": False},
        {"start": 110, "end": 112.001, "dur": 2.001, "classe": "pausa_longa", "cortada": False}]
    assert livro._pausas_do_vad({"in": 0, "out": 1}, {"vaos": "não é lista"}) is None
    man = livro.enriquecer_com_vad({"takes": [
        {"src": "vazio", "in": 0, "out": 1, "pausas": []},
        {"src": "ausente", "in": 0, "out": 1},
        {"src": "fallback", "audio_id": "quebrado", "in": 20, "out": 22, "preview_in": 0, "preview_out": 2}]},
        lambda k: {"vaos": [{"start": 0, "end": 1, "classe": "respiro"}]} if k == "fallback"
        else (_ for _ in ()).throw(RuntimeError("ilegível")) if k == "quebrado" else None)
    assert man["takes"][0]["pausas"] == []
    assert "pausas" not in man["takes"][1]
    assert man["takes"][2]["pausas"] == [{"start": 20, "end": 21, "dur": 1, "classe": "respiro", "cortada": False}]


def test_take_sem_palavras_vale_inteiro(tmp_path):
    _publicado(tmp_path)
    t4 = livro.trechos(tmp_path)[4]
    assert t4["palavras"] == []
    assert t4["runs"] == [{"in": 70.0, "out": 75.0, "texto": "obrigado"}]


def test_decisao_risca_palavra_corta_pausa_e_encolhe_a_duracao(tmp_path):
    _publicado(tmp_path)
    t0 = livro.trechos(tmp_path)[0]
    assert t0["palavras"][5]["word"] == "éé" and t0["palavras"][5].get("vicio")
    livro.decidir(tmp_path, t0["id"], {"palavrasFora": [
        {"i": 5, "word": "éé", "start": t0["palavras"][5]["start"]}]})
    t0 = livro.trechos(tmp_path)[0]
    assert "éé" not in t0["textoEfetivo"] and t0["palavras"][5]["fora"] is True
    assert len(t0["runs"]) == 2
    assert t0["duracaoAposCortes"] < t0["duracao"]
    soma = sum(r["out"] - r["in"] for r in t0["runs"])
    assert abs(t0["duracaoAposCortes"] - soma) < 1e-6
    livro.decidir(tmp_path, t0["id"], {"pausasCortadas": [dict(t0["pausas"][0])]})
    t0 = livro.trechos(tmp_path)[0]
    assert t0["pausas"][0]["cortada"] is True
    assert len(t0["runs"]) == 3
    assert t0["decisao"]["palavrasFora"] and t0["decisao"]["pausasCortadas"]


def test_palavra_riscada_reaplica_por_word_e_delta_start_quando_o_indice_mudou(tmp_path):
    t = {"in": 0, "out": 3, "texto": "a b c", "palavras": [
        {"word": "x", "start": 0.0, "end": 0.2}, {"word": "a", "start": 0.4, "end": 0.6},
        {"word": "b", "start": 0.8, "end": 1.0}, {"word": "c", "start": 1.2, "end": 1.4}]}
    # a decisão foi tomada quando «b» era i=1 em 0,7 s; agora é i=2 em 0,8 s
    p = livro.aplicar_decisao(t, {"palavrasFora": [{"i": 1, "word": "b", "start": 0.7}]})
    assert p["palavras"][2]["fora"] is True and "fora" not in p["palavras"][1]
    # longe demais (>0,3 s): não reaplica
    p = livro.aplicar_decisao(t, {"palavrasFora": [{"i": 1, "word": "b", "start": 2.0}]})
    assert not any(w.get("fora") for w in p["palavras"])
    # pausa por start/end ±0,05
    t2 = {"in": 0, "out": 1, "palavras": [], "pausas": [{"start": 0.40, "end": 0.60, "cortada": False}]}
    assert livro.aplicar_decisao(t2, {"pausasCortadas": [{"start": 0.44, "end": 0.63}]})["pausas"][0]["cortada"] is True
    assert livro.aplicar_decisao(t2, {"pausasCortadas": [{"start": 0.50, "end": 0.60}]})["pausas"][0]["cortada"] is False


def test_folga_alarga_e_encolhe_as_pontas_sem_inverter(tmp_path):
    _publicado(tmp_path)
    t1 = livro.trechos(tmp_path)[1]
    ini, fim = t1["runs"][0]["in"], t1["runs"][0]["out"]
    livro.decidir(tmp_path, t1["id"], {"folgaIn": 0.5, "folgaOut": 0.2})
    t1 = livro.trechos(tmp_path)[1]
    assert abs(t1["runs"][0]["in"] - (ini - 0.5)) < 1e-6
    assert abs(t1["runs"][-1]["out"] - (fim + 0.2)) < 1e-6
    assert abs(t1["duracaoAposCortes"] - (fim - ini + 0.7)) < 1e-6
    # encolher além do run inverteria in/out: fica como estava
    livro.decidir(tmp_path, t1["id"], {"folgaIn": -2.0, "folgaOut": -2.0})
    t1 = livro.trechos(tmp_path)[1]
    assert t1["runs"][0]["in"] < t1["runs"][0]["out"]
    assert t1["folgaIn"] == -2.0 and t1["folgaOut"] == -2.0


def test_pessoas_por_ordem_de_aparicao_e_renomeaveis(tmp_path):
    _publicado(tmp_path)
    lista = livro.trechos(tmp_path)
    fid = ids.fonte_id(C0001)
    assert lista[0]["pessoaId"] == fid + "::SPEAKER_00" and lista[0]["pessoa"] == "Pessoa 1"
    assert lista[3]["pessoa"] == "Pessoa 2"
    assert lista[5]["pessoa"] == "Pessoa não identificada"
    livro.renomear_pessoa(tmp_path, fid + "::SPEAKER_00", "Noiva")
    lista = livro.trechos(tmp_path)
    assert lista[0]["pessoa"] == "Noiva" and lista[1]["pessoa"] == "Noiva" and lista[3]["pessoa"] == "Pessoa 2"


def test_filtros_e_grupos(tmp_path):
    _publicado(tmp_path)
    lista = livro.trechos(tmp_path)
    livro.decidir(tmp_path, lista[0]["id"], {"escolhido": True})
    assert [t["id"] for t in livro.trechos(tmp_path, {"escolhido": True})] == [lista[0]["id"]]
    assert len(livro.trechos(tmp_path, {"pessoa": lista[3]["pessoaId"]})) == 2
    assert len(livro.trechos(tmp_path, {"pilha": "ouro"})) == 4
    assert len(livro.trechos(tmp_path, {"pilha": ["ouro", "variacao"]})) == 5
    assert len(livro.trechos(tmp_path, {"dur_min": 10})) == 2
    assert len(livro.trechos(tmp_path, {"dur_max": 5})) == 2
    assert len(livro.trechos(tmp_path, {"busca": "REALIZAÇÃO"})) == 1
    assert len(livro.trechos(tmp_path, {"busca": "abertura.wav"})) == 1
    assert len(livro.trechos(tmp_path, {"fonte": "ABERTURA.wav"})) == 1
    assert livro.trechos(tmp_path, {"busca": "nada disso"}) == []
    por_arquivo = livro.agrupar(lista, "arquivo")
    assert [g["arquivo"] for g in por_arquivo] == ["C0001.MP4", "ABERTURA.wav"]
    assert len(por_arquivo[0]["trechos"]) == 5
    por_pessoa = livro.agrupar(lista, "pessoa")
    assert [len(g["trechos"]) for g in por_pessoa] == [3, 2, 1]


def test_escolhidos_na_ordem_do_livro(tmp_path):
    _publicado(tmp_path)
    lista = livro.trechos(tmp_path)
    livro.reordenar(tmp_path, [lista[4]["id"], lista[1]["id"]])
    livro.decidir(tmp_path, lista[2]["id"], {"escolhido": True})   # sem ordem: vai para o fim
    assert [t["id"] for t in livro.escolhidos(tmp_path)] == [lista[4]["id"], lista[1]["id"], lista[2]["id"]]


def test_score_de_melhores_json_entra_no_trecho(tmp_path):
    _publicado(tmp_path)
    lista = livro.trechos(tmp_path)
    (tmp_path / "falas" / "melhores.json").write_text(json.dumps({
        "schema": 1, "heuristica": {lista[0]["id"]: {"score": 82, "motivo": "ouro, frase inteira"}},
        "ia": {lista[1]["id"]: {"score": 91, "motivo": "abre o tema"}}}), encoding="utf-8")
    lista = livro.trechos(tmp_path)
    assert (lista[0]["score"], lista[0]["scoreFonte"]) == (82, "heuristica")
    assert (lista[1]["score"], lista[1]["motivo"], lista[1]["scoreFonte"]) == (91, "abre o tema", "ia")
    assert lista[2]["score"] is None and lista[2]["scoreFonte"] == ""


# ------------------------------------------------ motor fala 2.0 (F3.7/F4.6)
V2_A = "G:/casamento ficticio/cam A/C0101.MP4"
V2_B = "G:/casamento ficticio/cam B/C0102.MP4"
V2_L = "G:/casamento ficticio/audio/LAPELA.wav"
CAMPOS_V2 = ("unidades", "variante", "qualidade", "eventos", "motivoPilha", "perfilLimpeza",
             "fonteAsr", "sprite", "spriteAbs")


def _publicado_v2(tmp_path, lote_id="L2"):
    lote = tmp_path / "lotes" / lote_id
    (lote / "analise_fala" / "transcripts").mkdir(parents=True)
    shutil.copy(FIX / "manifesto_lote_v2.json", lote / "DECUPADO_FALA_manifest.json")
    livro.publicar(tmp_path, "lote", str(lote / "DECUPADO_FALA_manifest.json"), lote=lote_id, rotulo="v2")
    return lote


def _man_v2():
    return json.loads((FIX / "manifesto_lote_v2.json").read_text(encoding="utf-8"))


def test_fixture_v2_e_coerente():
    """A fixture que o painel reusa: 3 fontes, 2 falantes, 1 família de retake,
    vícios tipados, e unidades que cobrem as palavras sem buraco."""
    man = _man_v2()
    assert set(man["originais"]) == {"C0101", "C0102", "LAPELA"}
    assert {t["falante"] for t in man["takes"]} == {"SPEAKER_00", "SPEAKER_01"}
    assert man["limpeza"]["perfil"] == "natural" and man["asr"]["por_audio"]
    familia = [t for t in man["takes"] if t.get("variante")]
    assert len(familia) == 2 and {t["variante"]["grupo"] for t in familia} == {0}
    assert [t["variante"]["escolhida"] for t in familia] == [False, True]
    tipos = {w.get("vicio_tipo") for t in man["takes"] for w in t["palavras"]} - {None}
    assert {"hesitacao", "repeticao", "fragmento", "marcador"} <= tipos
    assert any(w.get("marcador") for t in man["takes"] for w in t["palavras"])
    for t in man["takes"]:
        n = len(t["palavras"])
        us = t["unidades"]
        assert us[0]["i0"] == 0 and us[-1]["i1"] == n
        assert all(a["i1"] == b["i0"] for a, b in zip(us, us[1:]))
        for u in us:
            assert u["texto"] == " ".join(w["word"] for w in t["palavras"][u["i0"]:u["i1"]])
    assert "pausas" not in man["takes"][4], "um take sem pausas: VAD lazy (aqui sem arquivo)"


def test_trecho_carrega_os_campos_do_motor_v2(tmp_path):
    lote = _publicado_v2(tmp_path)
    man = _man_v2()
    lista = livro.trechos(tmp_path)
    assert len(lista) == 6
    fontes = {"C0101": ids.fonte_id(V2_A), "C0102": ids.fonte_id(V2_B), "LAPELA": ids.fonte_id(V2_L)}
    assert [t["id"] for t in lista] == ids.ids_dos_takes(man["takes"], fontes)
    for t, bruto in zip(lista, man["takes"]):
        for chave in CAMPOS_V2:
            assert chave in t, chave
        assert t["unidades"] == bruto["unidades"]
        assert t["variante"] == bruto.get("variante")
        assert t["qualidade"] == bruto["qualidade"]
        assert t["eventos"] == bruto["eventos"]
        assert t["motivoPilha"] == bruto["motivo_pilha"]
        assert t["perfilLimpeza"] == "natural"
        # vício tipado e marcador chegam na palavra projetada
        for w, wb in zip(t["palavras"], bruto["palavras"]):
            for k in ("vicio", "marcador", "vicio_tipo", "vicio_conf", "vicio_regra"):
                assert w.get(k) == wb.get(k), (t["id"], k)
    assert [t["fonteAsr"] for t in lista] == ["eleven"] * 5 + ["whisperx"]
    assert lista[1]["variante"]["escolhida"] is False and lista[2]["variante"]["escolhida"] is True
    assert lista[0]["variante"] is None
    assert lista[2]["eventos"][0]["texto"] == "(risos)"
    # miniatura: caminho relativo do manifesto + o absoluto ao lado do lote
    assert lista[0]["sprite"] == "sprites/fala/C0101_3_7.jpg"
    assert lista[0]["spriteAbs"] == str(lote / "sprites" / "fala" / "C0101_3_7.jpg").replace("\\", "/")
    assert lista[5]["midia"] == "audio" and lista[5]["sprite"] == "" and lista[5]["spriteAbs"] == ""
    assert lista[4]["pausas"] == []


def test_decisao_nao_apaga_o_carimbo_de_vicio_e_a_projecao_e_copia(tmp_path):
    _publicado_v2(tmp_path)
    t1 = livro.trechos(tmp_path)[1]
    i = next(k for k, w in enumerate(t1["palavras"]) if w.get("vicio_tipo") == "fragmento")
    livro.decidir(tmp_path, t1["id"], {"palavrasFora": [
        {"i": i, "word": t1["palavras"][i]["word"], "start": t1["palavras"][i]["start"]}]})
    t1 = livro.trechos(tmp_path)[1]
    assert t1["palavras"][i]["fora"] is True and t1["palavras"][i]["vicio_tipo"] == "fragmento"
    assert t1["palavras"][i]["vicio"] is True
    # mexer no que foi devolvido não contamina a próxima leitura
    t1["unidades"][0]["texto"] = "outra coisa"
    t1["variante"]["rank"] = 99
    t1["eventos"].append({"texto": "x"})
    de_novo = livro.trechos(tmp_path)[1]
    assert de_novo["unidades"][0]["texto"] != "outra coisa"
    assert de_novo["variante"]["rank"] == 2 and de_novo["eventos"] == []


def test_manifesto_antigo_projeta_os_campos_novos_vazios(tmp_path):
    _publicado(tmp_path)
    for t in livro.trechos(tmp_path):
        assert (t["unidades"], t["variante"], t["qualidade"], t["eventos"]) == ([], None, None, [])
        assert (t["motivoPilha"], t["perfilLimpeza"], t["fonteAsr"]) == ("", "", "")
        assert t["sprite"] == "" and t["spriteAbs"] == ""


def test_fonte_asr_por_take_por_audio_e_modo():
    take = {"src": "A", "audio_id": "aA"}
    assert livro._fonte_asr({}, take) == ""
    assert livro._fonte_asr({"asr": {"modo": "auto"}}, take) == ""
    assert livro._fonte_asr({"asr": {"modo": "whisperx"}}, take) == "whisperx"
    assert livro._fonte_asr({"asr": {"modo": "auto", "por_audio": {"aA": "eleven"}}}, take) == "eleven"
    assert livro._fonte_asr({"asr": {"por_audio": {"A": {"motor": "whisperx"}}}}, take) == "whisperx"
    assert livro._fonte_asr({"asr": {"por_audio": {"aA": {"fonte": "eleven"}}, "modo": "whisperx"}},
                            take) == "eleven"
    assert livro._fonte_asr({"asr": {"por_audio": {"aA": "eleven"}}}, dict(take, fonte_asr="whisperx")) == "whisperx"
    assert livro._fonte_asr({"asr": "torto"}, take) == ""
    assert livro._perfil_limpeza({"limpeza": {"perfil": "limpo"}}) == "limpo"
    assert livro._perfil_limpeza({"limpeza": "torto"}) == ""
