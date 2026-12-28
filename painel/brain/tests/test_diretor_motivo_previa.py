# -*- coding: utf-8 -*-
"""Fatia 7A / item 2: a prévia mostra por que o take foi escolhido.

RASTREIO (o que existe hoje):
  * `brain/diretor_criativo/partitura.py` escreve `motivo_leigo` em CADA evento —
    frase pronta, em português leigo ("plano-herói segurado no auge/drop", "corte
    seco na batida", "abertura pela sua regra (fachada/rua)").
  * `diretor_criativo_adapter.partitura_para_contrato_atual` transforma evento em
    clipe e copia movimento/take_id/ritmo — mas DEIXAVA o motivo pra trás. Era ali
    que a razão morria: o `RASCUNHO_*_clips.json`, único arquivo que a prévia lê,
    nunca a recebia.
  * O motor legado (o padrão) não produz motivo nenhum: nele a prévia continua
    sem dica, e isso não pode virar lixo na tela.

Estes testes cravam: a razão viaja até o clipe, o XML montado NÃO muda por causa
disso (LEI 3), e a prévia mostra a dica quando existe e nada quando não existe.
"""
import json
import subprocess
from pathlib import Path

from brain.editar import diretor_criativo_adapter as adapter

RAIZ = Path(__file__).resolve().parents[2]
PREVIA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "previa.js"


def _pool():
    return [
        {"src": f"P{i}", "orig": f"F:/P{i}.MOV", "in": 1.0, "out": 5.0,
         "score": float(i), "peak_frac": 0.5, "mag_media": 0.8,
         "fps_origem": 60, "direcao": "direita", "movimento": "pan",
         "mov_intensidade": "media", "enquadramento": "medio",
         "conteudo": f"pessoa-{i % 2}", "ocupacao": "media",
         "pos_sujeito": [0.2 + i * 0.1, 0.5]}
        for i in range(3)
    ]


def _plano(takes, com_motivo=True):
    eventos = [
        {"take_id": takes[0].id, "t_timeline_s": 0.0, "dur_timeline_s": 1.0,
         "in_s": 1.0, "out_s": 2.0, "movimento": "corte", "secao": "pre_drop"},
        {"take_id": takes[1].id, "t_timeline_s": 1.0, "dur_timeline_s": 1.0,
         "in_s": 1.0, "out_s": 2.0, "movimento": "hero", "secao": "drop"},
    ]
    if com_motivo:
        eventos[0]["motivo_leigo"] = "corte seco na batida"
        eventos[1]["motivo_leigo"] = "plano-herói segurado no auge/drop"
    return {"eventos": eventos}


def _camada():
    return {"id": "c1", "bpm": 120, "primeiraBatida": 2.0,
            "musica": {"dur_s": 4.0}}


# --------------------------------------------------------------- motor -> clipe
def test_motivo_do_diretor_viaja_do_evento_ate_o_clipe():
    takes, _ = adapter.takes_do_pool_atual(_pool())
    clips = adapter.partitura_para_contrato_atual(
        _plano(takes), takes, _camada(), fps=30)["clips"]
    assert [c.get("motivo_leigo") for c in clips] == [
        "corte seco na batida", "plano-herói segurado no auge/drop"]


def test_evento_sem_motivo_nao_inventa_campo_vazio():
    """Sem motivo no evento, o clipe fica sem a chave — a prévia distingue
    "não sei por quê" de "o motivo é uma frase vazia"."""
    takes, _ = adapter.takes_do_pool_atual(_pool())
    clips = adapter.partitura_para_contrato_atual(
        _plano(takes, com_motivo=False), takes, _camada(), fps=30)["clips"]
    assert all("motivo_leigo" not in c for c in clips)


def test_o_motivo_nao_muda_um_frame_da_montagem():
    """LEI 3: o campo é descritivo. O XML que vai pro Premiere e a geometria dos
    clipes têm que ser IDÊNTICOS com e sem o motivo."""
    takes, _ = adapter.takes_do_pool_atual(_pool())
    contexto = {"seq": {"fps": 30, "w": 1920, "h": 1080},
                "camadas": [_camada()],
                "resolucoes": {f"F:/P{i}.MOV": [3840, 2160] for i in range(3)}}
    geometria = []
    xmls = []
    for com in (True, False):
        clips = adapter.partitura_para_contrato_atual(
            _plano(takes, com_motivo=com), takes, _camada(), fps=30)["clips"]
        geometria.append([
            {k: v for k, v in c.items() if k != "motivo_leigo"} for c in clips])
        xml, _clips_xml, _mus = adapter._xmeml_da_saida(
            {"clips": clips}, contexto, "A")
        xmls.append(xml)
    assert geometria[0] == geometria[1]
    assert xmls[0] == xmls[1]


# ------------------------------------------------------------ clipe -> prévia
_PRE = r"""
global.window = {};
global.document = { createElement: function () { return { style: {}, appendChild: function () {} }; },
                    addEventListener: function () {} };
require(process.argv[1]);
var P = window.VIBE.previaDiretor;
"""


def _previa(snippet):
    r = subprocess.run(["node", "-e", _PRE + snippet, str(PREVIA_JS)],
                       capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=30)
    assert r.returncode == 0, (r.stdout or "") + (r.stderr or "")
    return r.stdout.strip().splitlines()[-1]


_CATALOGO = """
  var catalogo = [
    {orig: 'F:/P0.MOV', in: 1, out: 5, spriteAbs: 'C:/s/p0.jpg', nome: 'casal na pista'},
    {orig: 'F:/P1.MOV', in: 1, out: 5, spriteAbs: 'C:/s/p1.jpg', nome: 'banda no palco'}
  ];
"""


def test_miniatura_carrega_o_motivo_do_clipe():
    out = _previa(_CATALOGO + """
      var clips = {fps: 30, clips: [
        {orig: 'F:/P0.MOV', in: 1, out: 2, start: 0, dur_timeline_s: 1,
         motivo_leigo: 'corte seco na batida'},
        {orig: 'F:/P1.MOV', in: 1, out: 2, start: 1, dur_timeline_s: 1,
         motivo_leigo: 'plano-herói segurado no auge/drop'}]};
      console.log(JSON.stringify(P.miniaturasDoPlano(clips, catalogo, 6)));
    """)
    itens = json.loads(out)
    assert [i["motivo"] for i in itens] == [
        "corte seco na batida", "plano-herói segurado no auge/drop"]


def test_sem_motivo_a_miniatura_fica_com_motivo_vazio():
    """Motor legado: nenhum clipe traz motivo. A miniatura continua aparecendo."""
    out = _previa(_CATALOGO + """
      var clips = {fps: 30, clips: [
        {orig: 'F:/P0.MOV', in: 1, out: 2, start: 0, dur_timeline_s: 1}]};
      console.log(JSON.stringify(P.miniaturasDoPlano(clips, catalogo, 6)));
    """)
    itens = json.loads(out)
    assert len(itens) == 1 and itens[0]["motivo"] == ""


def test_dica_do_take_explica_em_portugues_e_cala_quando_nao_sabe():
    out = _previa("""
      console.log(JSON.stringify({
        com: P.dicaDoTake({nome: 'casal na pista', motivo: 'corte seco na batida'}),
        sem: P.dicaDoTake({nome: 'casal na pista', motivo: ''}),
        nada: P.dicaDoTake(null),
        lixo: P.dicaDoTake({nome: 'x', motivo: '   '})
      }));
    """)
    d = json.loads(out)
    assert d["com"].startswith("Por que o Diretor escolheu este take")
    assert "corte seco na batida" in d["com"]
    assert d["sem"] == "" and d["nada"] == "" and d["lixo"] == ""


def test_a_previa_pendura_a_dica_como_tooltip_so_quando_existe():
    js = PREVIA_JS.read_text(encoding="utf-8")
    corpo = js[js.index("function anexarMiniaturas("):js.index("function montarBlocos(")]
    assert "dicaDoTake" in corpo
    assert 'setAttribute("title"' in corpo
    # a dica só é pendurada dentro de uma guarda — sem motivo, nada na tela
    assert corpo.index("if (dica)") < corpo.index('setAttribute("title"')
