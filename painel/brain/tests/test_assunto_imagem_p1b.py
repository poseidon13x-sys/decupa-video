"""Contratos P1-B: fontes sem colisao e analise limitada a selecao."""
import json
import subprocess
from pathlib import Path

import pytest

from brain import decupar_pipeline as P


ROOT = Path(__file__).resolve().parents[2]
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"


def test_fontes_distintas_mesmo_basename_nao_colidem_em_mapas_ou_assets():
    clipes = [
        {"original": r"F:\Evento_A\C0001.MP4", "proxy": r"F:\Evento_A\Proxies\C0001.mov"},
        {"original": r"G:\Evento_B\C0001.MP4", "proxy": r"G:\Evento_B\Proxies\C0001.mov"},
        {"original": r"F:\Evento_A\C0002.MP4", "proxy": None},
    ]
    fontes = P.fontes_selecao(clipes)
    ids = [f["id"] for f in fontes]

    assert ids[0] != ids[1]
    assert ids[2] == "C0002"  # compatibilidade: basename unico continua igual
    assert P.mapa_proxies(clipes) == {f["id"]: f["proxy"] for f in fontes}
    assert P._cid(ids[0], 3.0) != P._cid(ids[1], 3.0)


def test_janelas_exatas_agrupam_mesma_fonte_sem_unir_buracos():
    fonte = P.fontes_selecao([
        {"original": r"F:\Evento\C0001.MP4", "janelas": [
            {"in": 8.0, "out": 10.0}, {"in": 1.0, "out": 3.0},
            {"in": 3.0, "out": 4.0}, {"in": 8.5, "out": 12.0},
        ]}
    ])[0]

    assert fonte["janelas"] == [(1.0, 4.0), (8.0, 12.0)]
    assert fonte["janela_chave"] != P.fontes_selecao([
        {"original": r"F:\Evento\C0001.MP4", "janelas": [{"in": 1.0, "out": 4.0}]}
    ])[0]["janela_chave"]


def test_manifesto_antigo_sem_janelas_permanece_arquivo_inteiro():
    fonte = P.fontes_selecao([{"original": r"F:\Evento\C0001.MP4"}])[0]
    assert fonte["janelas"] is None
    assert fonte["janela_chave"] == "arquivo_inteiro"


def test_worker_passa_janelas_ao_movimento_e_relimita_takes(monkeypatch, tmp_path):
    chamadas = []
    monkeypatch.setattr(P, "_dur_fps", lambda _p: (20.0, 30.0))
    monkeypatch.setattr(P, "analisar_fluxo", lambda path, **kw: (chamadas.append(("flow", kw["janelas"])) or {
        "fps": 30.0, "frames": [
            {"frame_index": 30, "magnitude": 1.0, "mean_h": 0.1,
             "mean_v": 0.2, "divergence": 0.3, "blur": 100.0, "region_magnitudes": [1.0]},
            {"frame_index": 240, "magnitude": 1.0, "mean_h": 0.1,
             "mean_v": 0.2, "divergence": 0.3, "blur": 100.0, "region_magnitudes": [1.0]},
        ]}))
    monkeypatch.setattr(P, "detectar_shots", lambda path, **kw: (chamadas.append(("shots", kw["janelas"])) or [(1.0, 12.0)]))
    monkeypatch.setattr(P, "montar_takes", lambda *_: [
        {"in": 0.0, "out": 20.0, "motion_type": "pan", "confidence": 0.9}])

    _fid, _serie, ent, _dt = P._mov_worker({"id": "C0001", "analise": str(tmp_path / "a.mp4"),
                                              "janelas": [(1.0, 4.0), (8.0, 12.0)]},
                                             {"corte_min_seg": 0.5})
    assert chamadas == [("flow", [(0.75, 4.25), (7.75, 12.25)]),
                        ("shots", [(0.75, 4.25), (7.75, 12.25)])]
    assert ent["coalescer"] == [[1.0, 4.0], [8.0, 12.0]]


def test_cache_de_movimento_e_ritmo_nao_reusa_janelas_de_outra_selecao(tmp_path):
    fonte = P.fontes_selecao([{"original": r"F:\Evento\C0001.MP4", "janelas": [{"in": 1, "out": 4}]}])[0]
    fsd = tmp_path / "flow_series"
    fsd.mkdir()
    (fsd / (fonte["id"] + ".json")).write_text("{}", encoding="utf-8")
    fronteiras = {fonte["id"]: {"janela_chave": "outra-selecao"}}
    visao = {fonte["id"]: {"janela_chave": "outra-selecao"}}

    assert not P.cache_fonte_valido(fonte, fronteiras, visao, str(fsd))


def test_tile_de_ritmo_muda_quando_a_selecao_muda(tmp_path):
    fonte_a = P.fontes_selecao([
        {"original": r"F:\Evento\C0001.MP4", "janelas": [{"in": 1, "out": 4}]}
    ])[0]
    fonte_b = P.fontes_selecao([
        {"original": r"F:\Evento\C0001.MP4", "janelas": [{"in": 8, "out": 12}]}
    ])[0]

    assert P._tile_ritmo_path(str(tmp_path), fonte_a) != P._tile_ritmo_path(str(tmp_path), fonte_b)


def test_worker_reinicia_coalescedor_em_cada_janela(monkeypatch, tmp_path):
    monkeypatch.setattr(P, "_dur_fps", lambda _p: (20.0, 30.0))
    monkeypatch.setattr(P, "analisar_fluxo", lambda _path, **_kw: {
        "fps": 30.0,
        "frames": [
            {"frame_index": 30, "magnitude": 1.0, "mean_h": 0.1, "mean_v": 0.2,
             "divergence": 0.3, "blur": 100.0, "region_magnitudes": [1.0]},
            {"frame_index": 240, "magnitude": 1.0, "mean_h": 0.1, "mean_v": 0.2,
             "divergence": 0.3, "blur": 100.0, "region_magnitudes": [1.0]},
        ],
    })
    monkeypatch.setattr(P, "detectar_shots", lambda _path, **_kw: [(1.0, 4.0), (8.0, 12.0)])
    chamadas = []

    def montar(flow, shots, _preset):
        chamadas.append(([f["frame_index"] for f in flow["frames"]], list(shots)))
        a, b = shots[0]
        return [{"in": a, "out": b, "motion_type": "pan", "confidence": 0.9}]

    monkeypatch.setattr(P, "montar_takes", montar)
    P._mov_worker({"id": "C0001", "analise": str(tmp_path / "a.mp4"),
                   "janelas": [(1.0, 4.0), (8.0, 12.0)]},
                  {"corte_min_seg": 0.5})

    assert chamadas == [([30], [(1.0, 4.0)]), ([240], [(8.0, 12.0)])]


def test_ritmo_de_uma_janela_nao_monta_tile_do_arquivo_inteiro(monkeypatch, tmp_path):
    chamadas = []
    monkeypatch.setattr(P, "montar_tile", lambda src, ini, dur, out, **kw: (
        chamadas.append((src, ini, dur, out, kw)) or Path(out).write_bytes(b"tile")
    ))
    monkeypatch.setattr(P, "_visao_json", lambda *_args, **_kw: {
        "n_takes": 2, "dur_tipica_s": 2.0
    })
    tile = str(tmp_path / "ritmo.jpg")

    _fid, ent, _dt = P._ritmo_worker("C0001", "proxy.mov", 60.0, tile, True,
                                      janelas=[(10.0, 14.0)])

    assert chamadas[0][1:3] == (10.0, 4.0)
    assert ent == {"n_takes": 2, "dur_tipica_s": 2.0}


def test_ritmo_de_janelas_distantes_nao_le_o_buraco(monkeypatch, tmp_path):
    monkeypatch.setattr(P, "montar_tile", lambda *_args, **_kw: (
        pytest.fail("não deve montar um intervalo contínuo atravessando o buraco")
    ))

    _fid, ent, _dt = P._ritmo_worker(
        "C0001", "proxy.mov", 60.0, str(tmp_path / "ritmo.jpg"), True,
        janelas=[(1.0, 4.0), (20.0, 24.0)])

    assert ent == {"n_takes": 2, "dur_tipica_s": 4.0}


def test_livre_runtime_agrupa_janelas_por_caminho_e_mapeia_take_por_id():
    harness = r'''
const assert = require("assert").strict, fs = require("fs"), vm = require("vm");
const VIBE = {ponte:{}, acoes:{}, views:{}, favoritos:{}, fila:{}, gateProxies:{}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
const man = VIBE.manifestDecupSel({fps:24, clips:[
 {orig:"F:/Evento_A/C0001.MP4", srcIn:1, srcOut:3, t0:10, t1:12, track:0},
 {orig:"F:/Evento_A/C0001.MP4", srcIn:3, srcOut:4, t0:20, t1:21, track:0},
 {orig:"G:/Evento_B/C0001.MP4", srcIn:8, srcOut:12, t0:30, t1:34, track:1}
]}, {w:1920,h:1080});
assert.equal(man.clipes.length, 2);
assert.deepEqual(JSON.parse(JSON.stringify(man.entrada)), {schema:1,tipo:"selecao_timeline"});
assert.notEqual(man.clipes[0].fonteId, man.clipes[1].fonteId);
assert.deepEqual(JSON.parse(JSON.stringify(man.clipes[0].janelas)), [{in:1,out:4}]);
const cortes = VIBE.intersecoesDecupSel({fonteId:man.clipes[1].fonteId, in:9, out:11, pilha:"ouro"},
 [{orig:"F:/Evento_A/C0001.MP4", fonteId:man.clipes[0].fonteId, srcIn:1, srcOut:4, t0:10, track:0},
  {orig:"G:/Evento_B/C0001.MP4", fonteId:man.clipes[1].fonteId, srcIn:8, srcOut:12, t0:30, track:1}]);
assert.deepEqual(JSON.parse(JSON.stringify(cortes)), [{track:1,tIn:31,tOut:33,pilha:"ouro"}]);
assert.deepEqual(JSON.parse(JSON.stringify(VIBE.argsDecupSelPipeline("entrada.json","C:/work",{acervo_nome:"Cerimônia"}))),[
 "entrada.json","C:/work","--ordem","cronologica","--manter-sprites","1","--emitir-takes",
 "--acervo","Cerimônia","--entrada-selecao","--registrar-sem-ativar"]);
assert.ok(VIBE.argsDecupSelPipeline("entrada.json","C:/work",{}).indexOf("LIVRE_SELECAO") >= 0);
'''
    completed = subprocess.run(["node", "-e", harness, str(LIVRE_JS)], cwd=ROOT,
                               capture_output=True, text=True, check=False)
    assert completed.returncode == 0, completed.stdout + completed.stderr
