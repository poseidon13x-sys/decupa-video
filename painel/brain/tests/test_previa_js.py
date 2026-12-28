# -*- coding: utf-8 -*-
"""previa.js: núcleo puro da prévia dos cortes do Diretor (plano→ticks,
rajadas, conversão por bloco, resumo leigo). pytest chama node no módulo real,
padrão test_fila_js.py/test_waveform_js.py."""
import json
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
PREVIA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "previa.js"

_PRE = r"""
global.window = {};
global.document = { createElement: function () { return { style: {}, appendChild: function () {} }; },
                    addEventListener: function () {} };
require(process.argv[1]);
var P = window.VIBE.previaDiretor;
"""


def _previa(snippet):
    r = subprocess.run(["node", "-e", _PRE + snippet, str(PREVIA_JS)],
                       capture_output=True, text=True, encoding="utf-8", timeout=30)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip().splitlines()[-1]


def test_cortes_dedup_e_efeito():
    out = _previa("""
      var clips = {fps: 30, clips: [
        {_start_f: 0, _dur_f: 30, track: 0}, {_start_f: 0, _dur_f: 30, track: 1},
        {_start_f: 30, _dur_f: 2, track: 0}]};
      var fx = [{start_f: 30, familia: 'flash'}];
      console.log(JSON.stringify(P.cortesDoPlano(clips, fx)));
    """)
    cortes = json.loads(out)
    assert len(cortes) == 2                      # dedup do start 0
    assert cortes[0]["efeito"] is False
    assert cortes[1]["efeito"] is True


def test_cortes_formato_real_frame_exato_com_overshoot():
    # formato REAL do RASCUNHO_A_clips.json (diretor.py, motor clássico):
    # start/in/out em SEGUNDOS frame-exatos + boundaries inteiros explícitos;
    # o out ganha overshoot +2 frames quando o próximo clipe é contíguo.
    # efeitos reais: {efeitos: [{alvo: {start: s}, ativo, familia}]}.
    out = _previa("""
      var exato = function (f) { return f / 30; };
      var clips = {fps: 30, clips: [
        {orig: 'a', in: exato(0), out: exato(32), start: exato(0),
         _start_f: 0, _dur_f: 30, track: 0, audio: 'nenhum'},
        {orig: 'b', in: exato(100), out: exato(102), start: exato(30),
         _start_f: 30, _dur_f: 2, track: 0, audio: 'nenhum'}]};
      var fx = {efeitos: [
        {ativo: false, familia: 'glitch', alvo: {track: 0, start: exato(0), end: exato(30)}},
        {ativo: true, familia: 'flash', alvo: {track: 0, start: exato(30), end: exato(32)}}]};
      console.log(JSON.stringify(P.cortesDoPlano(clips, fx)));
    """)
    cortes = json.loads(out)
    assert [c["start_f"] for c in cortes] == [0, 30]
    assert cortes[0]["dur_f"] == 30              # overshoot aparado pelo próximo start
    assert cortes[0]["efeito"] is False          # efeito desmarcado (ativo: false) não conta
    assert cortes[1]["dur_f"] == 2
    assert cortes[1]["efeito"] is True           # casado pelo alvo.start em segundos


def test_rajada_agrupa_runs_de_3_ou_mais():
    out = _previa("""
      var c = [{start_f:0,dur_f:10},{start_f:10,dur_f:2},{start_f:12,dur_f:3},
               {start_f:15,dur_f:2},{start_f:17,dur_f:20}].map(function(x){
                 return {start_f:x.start_f, dur_f:x.dur_f, efeito:false};});
      console.log(JSON.stringify(P.agruparRajadas(c)));
    """)
    itens = json.loads(out)
    tipos = [i["tipo"] for i in itens]
    assert tipos == ["corte", "rajada", "corte"]
    assert itens[1]["n"] == 3
    assert itens[1]["t0_f"] == 10 and itens[1]["t1_f"] == 17


def test_rajada_curta_volta_como_cortes_normais():
    out = _previa("""
      var c = [{start_f:0,dur_f:2,efeito:false},{start_f:2,dur_f:2,efeito:true},
               {start_f:4,dur_f:30,efeito:false}];
      console.log(JSON.stringify(P.agruparRajadas(c)));
    """)
    itens = json.loads(out)
    assert [i["tipo"] for i in itens] == ["corte", "efeito", "corte"]


def test_bloco_recorta_e_converte():
    out = _previa("""
      var itens = [{tipo:'corte', t_f: 300}, {tipo:'corte', t_f: 6000}];
      var cam = {bpm: 140, primeiraBatida: 10.5,
                 musica: {offset_timeline: 10, dur_s: 60, drops: [30], fase_s: 0.5}};
      console.log(JSON.stringify(P.blocoDaCamada(itens, 30, cam)));
    """)
    b = json.loads(out)
    assert b["cortes"] == [{"t": 0.0, "tipo": "corte"}]   # 6000f=200s cai fora dos 60s
    assert abs(b["primeira"] - 0.5) < 1e-6
    assert b["durS"] == 60
    assert b["bpm"] == 140
    assert b["drops"] == [30]
    assert b["stats"] == {"cortes": 1, "rajadas": 0, "efeitos": 0}


def test_bloco_conta_rajada_no_resumo():
    out = _previa("""
      var itens = [{tipo:'rajada', t0_f: 30, t1_f: 90, n: 4, fx: 1},
                   {tipo:'efeito', t_f: 150}];
      var cam = {bpm: 120, primeiraBatida: 0,
                 musica: {offset_timeline: 0, dur_s: 60, drops: []}};
      console.log(JSON.stringify(P.blocoDaCamada(itens, 30, cam)));
    """)
    b = json.loads(out)
    assert b["cortes"][0]["tipo"] == "rajada"
    assert b["cortes"][0]["n"] == 4
    assert b["stats"] == {"cortes": 5, "rajadas": 1, "efeitos": 2}


def test_resumo_leigo():
    out = _previa("console.log(P.resumoLeigo({cortes: 212, rajadas: 14, efeitos: 9}));")
    assert out.strip() == "212 cortes · 14 rajadas · 9 com efeito"


def _src(nome):
    return (RAIZ / "extension-vibe" / "js" / "v4" / nome).read_text(encoding="utf-8")


def test_contrato_dom_exportado():
    src = _src("previa.js")
    assert "montarPrevia" in src and "lerJson" in src
    assert "somenteLeitura" in src and "luzinha" in src   # usa o modo conferência
    assert "não consegui montar a prévia — dá pra montar mesmo assim" in src


def test_index4_carrega_previa():
    html = (RAIZ / "extension-vibe" / "index4.html").read_text(encoding="utf-8")
    o_wave = html.index("js/v4/waveform.js")
    o_prev = html.index("js/v4/previa.js")
    o_fluxo = html.index("js/v4/fluxo.js")
    assert o_wave < o_prev < o_fluxo


def test_modal_aceita_corpo_el():
    src = _src("ui.js")
    assert "corpoEl" in src


def test_montar_previa_failsoft_sem_leitura():
    # sem XMLHttpRequest no node, lerJson cai no fail-soft -> cb(null) e o
    # contrato {el, destruir} continua de pé (a prévia NUNCA bloqueia montar)
    out = _previa("""
      var r = P.montarPrevia({camadas: [{bpm: 120}], clipsPath: 'C:/nao-existe.json'},
        function (resumo) { console.log(JSON.stringify({resumo: resumo})); });
      if (!r || !r.el || typeof r.destruir !== 'function') { throw new Error('contrato el/destruir'); }
      r.destruir();
    """)
    dados = json.loads(out)
    assert dados["resumo"] is None


def test_simulacao_leve_usa_duracao_real_e_cpm_sem_hardcode():
    out = _previa("""
      var sim = P.simularReceita({fps: 30, cpm: 40, recipeKey: 'regras', regioes: [
        {inicio: 10, fim: 70, cam: {id: 'a', musica: {offset_timeline: 10, dur_s: 90}}},
        {inicio: 80, fim: 110, cam: {id: 'b', musica: {offset_timeline: 80, dur_s: 45}}}
      ]});
      console.log(JSON.stringify(sim));
    """)
    sim = json.loads(out)
    assert sim["duracaoS"] == 90
    assert sim["cortesEstimados"] == 60
    assert [b["cortesEstimados"] for b in sim["blocos"]] == [40, 20]
    assert sim["blocos"][0]["cortes"][0]["t"] >= 0
    assert sim["leve"] is True


def test_trocar_receita_muda_desenho_sem_planejamento_pesado():
    out = _previa("""
      var base = {fps: 30, cpm: 41, regioes: [
        {inicio: 0, fim: 60, cam: {id: 'a', musica: {offset_timeline: 0, dur_s: 60}}}
      ]};
      base.recipeKey = 'formatura'; var a = P.simularReceita(base);
      base.recipeKey = 'festa_eletronica'; var b = P.simularReceita(base);
      console.log(JSON.stringify({a:a.blocos[0].cortes, b:b.blocos[0].cortes}));
    """)
    dados = json.loads(out)
    assert dados["a"] != dados["b"]
    assert len(dados["a"]) == len(dados["b"]) == 41


def test_simulacao_de_markers_usa_os_tempos_literais_sem_cpm():
    out = _previa("""
      var sim = P.simularReceita({fps: 30, cutOrigin: 'markers', cpm: 70, regioes: [{
        inicio: 2, fim: 10, markers: true, nCortes: 4,
        cam: {cutTimes: [2, 4.5, 7, 10], trilhaTimeline: {
          dur_s: 12, energia: {passo_s: 0.05, v: [0.1, 0.5]}}}
      }]});
      console.log(JSON.stringify(sim));
    """)
    sim = json.loads(out)
    assert sim["cutOrigin"] == "markers"
    assert sim["marcadores"] == 4
    assert sim["cortesEstimados"] == 3
    assert sim["blocos"][0]["cortesEstimados"] == 3
    assert [c["t"] for c in sim["blocos"][0]["cortes"]] == [2, 4.5, 7, 10]


def test_rotulo_cpm_reage_a_duracao_real():
    out = _previa("""
      console.log(JSON.stringify({
        n: P.estimativaCortes(90, 41),
        texto: P.rotuloEstimativa(90, 41),
        outro: P.rotuloEstimativa(90, 25)
      }));
    """)
    dados = json.loads(out)
    assert dados["n"] == 62
    assert dados["texto"] == "este vídeo terá aproximadamente 62 cortes/takes"
    assert dados["outro"] == "este vídeo terá aproximadamente 38 cortes/takes"


def test_fluxo_mostra_simulacao_ao_entrar_e_atualiza_no_dropdown():
    src = _src("fluxo.js")
    assert "VIBE.previaDiretor.montarSimulacao" in src
    assert "simulacaoEntrada.atualizar" in src
    assert src.index("VIBE.previaDiretor.montarSimulacao") < src.index(
        'campoMontar("Como cortar?"'
    )
