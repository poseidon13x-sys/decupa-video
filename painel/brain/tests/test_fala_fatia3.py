# -*- coding: utf-8 -*-
"""Fatia 3: Fala completa, navegável e com uma única marcação visível."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from brain.narrativa import pipeline_narrativa as narrativa


ROOT = Path(__file__).resolve().parents[2]
FALA = ROOT / "extension-vibe" / "js" / "v4" / "fala.js"
FALA_UI = ROOT / "extension-vibe" / "js" / "v4" / "fala-ui.js"
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"
NAV = ROOT / "extension-vibe" / "js" / "v4" / "nav.js"
BRIEFING_UI = ROOT / "extension-vibe" / "js" / "v4" / "briefing-ui.js"
LARGADA_UI = ROOT / "extension-vibe" / "js" / "v4" / "largada-ui.js"
INDEX = ROOT / "extension-vibe" / "index4.html"
EDITAR = ROOT / "jsx" / "editar.jsx"


def _node(snippet: str):
    harness = r"""
const fs = require("fs");
const vm = require("vm");
const contexto = {window: {VIBE: {}}, JSON, Object, Array, Number, String,
  Boolean, RegExp, Error, Math, Date, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto,
  {filename: process.argv[1]});
""" + snippet
    resultado = subprocess.run(
        ["node", "-e", harness, str(FALA)], cwd=ROOT,
        capture_output=True, text=True, encoding="utf-8", timeout=30,
    )
    assert resultado.returncode == 0, resultado.stderr
    return json.loads(resultado.stdout.strip().splitlines()[-1])


def _manifesto():
    return {
        "originais": {
            "A": "F:/cartao/Pessoa A.mov",
            "B": "F:/acervo/Pessoa B.mov",
        },
        "takes": [
            {"src": "A", "in": 0.1, "out": 2.0, "pilha": "ouro",
             "texto": "Abertura escolhida pela IA", "falante": "SPEAKER_00",
             "palavras": [{"word": "Abertura", "start": 0.1, "end": 0.5}]},
            {"src": "A", "in": 8.0, "out": 10.0, "pilha": "lixo",
             "texto": "Bastidor que também precisa aparecer", "falante": "SPEAKER_01",
             "palavras": [{"word": "Bastidor", "start": 8.0, "end": 8.5}]},
            {"src": "B", "in": 20.0, "out": 24.0, "pilha": "variacao",
             "texto": "Uma palavra especial fora do ouro",
             "palavras": [{"word": "especial", "start": 21.0, "end": 21.5}]},
            {"src": "B", "in": 40.0, "out": 76.0, "pilha": "ouro",
             "texto": "Uma fala longa", "falante": "SPEAKER_00",
             "palavras": [{"word": "longa", "start": 40.0, "end": 41.0}]},
        ],
    }


def test_padrao_mostra_tudo_agrupado_e_ia_so_filtra_quando_ligada():
    resultado = _node(
        "var F=contexto.window.VIBE.falaCompleta;"
        f"var e=F.criarEstado({json.dumps(_manifesto(), ensure_ascii=False)});"
        "var todos=F.filtrar(e); var grupos=F.agrupar(todos);"
        "e.filtro.ia=true; var ia=F.filtrar(e);"
        "e.filtro.ia=false; e.filtro.busca='especial'; var busca=F.filtrar(e);"
        "e.filtro.busca=''; e.filtro.pessoa=e.blocos[1].pessoaId; var pessoa=F.filtrar(e);"
        "e.filtro.pessoa='todas'; e.filtro.duracao='longa'; var longa=F.filtrar(e);"
        "console.log(JSON.stringify({padrao:e.padraoIA, todos:todos.length,"
        " grupos:grupos.map(function(g){return [g.arquivo,g.blocos.length];}),"
        " ia:ia.map(function(b){return b.pilha;}), busca:busca[0].texto,"
        " pessoa:pessoa.map(function(b){return b.texto;}), longa:longa.length}));"
    )

    assert resultado["padrao"] is False
    assert resultado["todos"] == 4
    assert resultado["grupos"] == [["Pessoa A.mov", 2], ["Pessoa B.mov", 2]]
    assert resultado["ia"] == ["ouro", "ouro"]
    assert resultado["busca"] == "Uma palavra especial fora do ouro"
    assert resultado["pessoa"] == ["Bastidor que também precisa aparecer"]
    assert resultado["longa"] == 1


def test_ordem_escolhida_vira_plano_contiguo_a_partir_do_playhead():
    resultado = _node(
        "var F=contexto.window.VIBE.falaCompleta;"
        f"var e=F.criarEstado({json.dumps(_manifesto(), ensure_ascii=False)});"
        "e=F.alternarEscolhido(e,e.blocos[2].id);"
        "e=F.alternarEscolhido(e,e.blocos[0].id);"
        "var p=F.planoInsercao(e,12.5);"
        "console.log(JSON.stringify({ordem:e.escolhidos, plano:p}));"
    )

    assert len(resultado["ordem"]) == 2
    assert [item["path"] for item in resultado["plano"]] == [
        "F:/acervo/Pessoa B.mov", "F:/cartao/Pessoa A.mov",
    ]
    assert resultado["plano"][0]["t"] == pytest.approx(12.5)
    assert resultado["plano"][1]["t"] == pytest.approx(16.5)
    assert resultado["plano"][0]["in"] == pytest.approx(20.0)
    assert resultado["plano"][0]["out"] == pytest.approx(24.0)


def test_manifesto_de_arquivos_preserva_caminhos_e_basenames_repetidos():
    resultado = _node(r"""
var F=contexto.window.VIBE.falaCompleta;
var m=F.manifestoDeArquivos([
  "F:/cartao-A/C0001.MOV", "G:/cartao-B/C0001.MOV"
], {sequenceID:"seq-cliente",nome:"CLIENTE FINAL",w:1920,h:1080,fps:29.97});
console.log(JSON.stringify(m));
""")

    assert [c["original"] for c in resultado["clipes"]] == [
        "F:/cartao-A/C0001.MOV", "G:/cartao-B/C0001.MOV",
    ]
    assert len({c["fonteId"] for c in resultado["clipes"]}) == 2
    assert resultado["sequencia"]["fps"] == pytest.approx(29.97)
    assert resultado["projeto_sequence_id"] == "seq-cliente"


def test_silencios_longos_sao_aparados_sem_sumir_com_fala_e_pessoa_e_derivada():
    transcript = {"segmentos": [{"words": [
        {"word": "primeira", "start": 1.0, "end": 1.4},
        {"word": "fala", "start": 1.4, "end": 1.9},
        {"word": "segunda", "start": 22.0, "end": 22.5},
        {"word": "fala", "start": 22.5, "end": 23.0},
    ]}]}
    vad = {"fala": [[0.9, 2.0], [21.9, 23.1]]}

    blocos = narrativa._takes_de_fala(transcript, vad)

    assert [b["texto"] for b in blocos] == ["primeira fala", "segunda fala"]
    assert len(blocos) == 2
    assert blocos[0]["out"] < 3.0 and blocos[1]["in"] > 21.0
    assert narrativa._falante_do_take(
        blocos[0],
        [{"start": 0.8, "end": 2.1, "falante": "SPEAKER_07"}],
    ) == "SPEAKER_07"


def test_tela_propria_tem_busca_previa_filtro_off_e_unico_lugar_de_marcar():
    index = INDEX.read_text(encoding="utf-8")
    nav = NAV.read_text(encoding="utf-8")
    ui = FALA_UI.read_text(encoding="utf-8")
    fluxo = FLUXO.read_text(encoding="utf-8")
    briefing = BRIEFING_UI.read_text(encoding="utf-8")
    largada = LARGADA_UI.read_text(encoding="utf-8")

    assert index.index('js/v4/fala.js') < index.index('js/v4/fala-ui.js') < index.index('js/v4/nav.js')
    # cutover F6: a sub-aba Montar ▸ Fala morreu, então o host da tela deixou
    # de ser o nav.js. A tela NÃO ficou órfã: quem a hospeda agora é a etapa
    # «6 · Fala» do Produzir, pela mesma porta de sempre.
    assert "VIBE.falaUI" not in nav
    produzir_fala = (ROOT / "extension-vibe" / "js" / "v4" / "produzir-fala.js").read_text(encoding="utf-8")
    assert "VIBE.falaUI.render(host)" in produzir_fala
    assert "VIBE.falaUI.pararAudio" in produzir_fala

    for texto in (
        "+ Arquivos", "Usar seleção da timeline", "Buscar palavra ou frase",
        "Sugestão IA: desligada", "Pessoa: todas", "Duração: qualquer",
        # rename da fatia F4.6 (R10): o aviso do ripple passou a morar no rótulo
        "Ouvir", "inserir agora ⚠ abre espaço", "Arquivos marcados como fala",
    ):
        assert texto in ui
    assert "new Audio(" in ui and "timeupdate" in ui and "isConnected" in ui
    assert 'evalJsx("editarInserirFalas"' in ui

    assert "Ir para Montar ▸ Fala" in briefing
    assert "Ir para Preparar e marcar falas" not in briefing
    assert "Somente os marcados" not in largada
    assert "Também dá para marcar a caixinha" not in largada

    movimento = fluxo[fluxo.index("async function decuparFluxoSegue"):
                      fluxo.index("function originaisDuvidosos")]
    assert "var separadosFala = dividirPorFala(manifest)" in movimento
    assert "var somenteMovimento = separadosFala.mov" in movimento
    assert "decuparMarcarFalas(host, manifest" not in movimento
    assert "Marque os arquivos em Montar ▸ Fala" in movimento


def test_host_insere_subclipes_com_video_e_audio_sem_renomear_sequencia():
    jsx = EDITAR.read_text(encoding="utf-8")
    # 26/08 (regra do dono): a fala entra SEM ripple, em trilhas livres — vídeo e
    # áudio como subclipes separados (0,1,0 / 0,0,1), overwriteClip, nunca insertClip
    inicio = jsx.index("/* ---------------- FALAS: plantio sem ripple")
    trecho = jsx[inicio:jsx.index("/* ---------------- ÁUDIO:", inicio)]

    assert "_editarSeqPorId(sequenceID)" in trecho
    assert "createSubClip" in trecho
    assert ", 0, 1, 0)" in trecho and ", 0, 0, 1)" in trecho
    assert ".overwriteClip(" in trecho
    assert ".insertClip(" not in trecho
    assert "playhead" in trecho.lower()
    assert ".name =" not in trecho
    subprocess.run(
        ["node", "--check", str(FALA)], cwd=ROOT, check=True,
        capture_output=True, text=True, timeout=30,
    )
    subprocess.run(
        ["node", "--check", str(FALA_UI)], cwd=ROOT, check=True,
        capture_output=True, text=True, timeout=30,
    )
