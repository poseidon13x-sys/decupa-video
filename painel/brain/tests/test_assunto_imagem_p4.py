"""Contratos P4: etapas independentes no mesmo acervo da selecao."""
import json
import subprocess
import sys
from pathlib import Path

import pytest

from brain import acervo_selecao as AS
from brain.editar import audio_acabamento as AUDIO


def _movimento(takes=None, lixo=None, estado="concluido"):
    return {
        "sequencia": {"fps": 30},
        "originais": {"A": "F:/brutos/A.mov"},
        "takes": takes if takes is not None else [{"src": "A", "in": 1, "out": 2}],
        "lixo": lixo if lixo is not None else [],
        "movimento": {"schema": 1, "estado": estado,
                       "vazio": not bool((takes or []) + (lixo or []))},
    }


def test_fala_do_acervo_prefere_anotacao_sem_migrar_ou_tocar_legado(tmp_path):
    legado = tmp_path / "DECUPADO_FALA_manifest.json"
    legado.write_text(json.dumps({"takes": [{"src": "A", "texto": "legado"}]}), encoding="utf-8")
    manifesto = _movimento()
    manifesto["anotacoes"] = {"fala": {"takes": [{"src": "A", "texto": "deste acervo"}]}}
    antes = legado.read_text(encoding="utf-8")

    fala = AS.fala_do_acervo(manifesto, str(tmp_path), {"fala": legado.name})

    assert fala["takes"][0]["texto"] == "deste acervo"
    assert legado.read_text(encoding="utf-8") == antes
    assert "fala" not in manifesto["anotacoes"] or manifesto["anotacoes"]["fala"] is not None


def test_fala_do_acervo_cai_no_legado_sem_gravar_no_manifesto(tmp_path):
    legado = tmp_path / "DECUPADO_FALA_manifest.json"
    legado.write_text(json.dumps({"takes": [{"src": "A", "texto": "legado"}]}), encoding="utf-8")
    manifesto = _movimento()

    fala = AS.fala_do_acervo(manifesto, str(tmp_path), {"fala": legado.name})

    assert fala["takes"][0]["texto"] == "legado"
    assert "anotacoes" not in manifesto


def test_audio_reune_fala_propria_de_todos_os_acervos_marcados(tmp_path):
    caminhos = []
    for nome, src in (("Cerimonia", "A"), ("Festa", "B")):
        caminho = tmp_path / (nome + ".json")
        movimento = _movimento()
        movimento["originais"] = {src: "F:/brutos/%s.mov" % src}
        movimento["anotacoes"] = {"fala": {
            "originais": {src: "F:/brutos/%s.mov" % src},
            "takes": [{"src": src, "in": 1, "out": 2, "pilha": "ouro"}],
        }}
        caminho.write_text(json.dumps(movimento), encoding="utf-8")
        caminhos.append(caminho)
    legado = tmp_path / "fala_velha.json"
    legado.write_text(json.dumps({
        "originais": {"V": "F:/brutos/VELHA.mov"},
        "takes": [{"src": "V", "in": 3, "out": 4, "pilha": "ouro"}],
    }), encoding="utf-8")
    vibe = {
        "decupagens": {"movimento": str(caminhos[0]), "fala": str(legado)},
        "acervos": {"Cerimonia": str(caminhos[0]), "Festa": str(caminhos[1])},
        "eventos_marcados": ["Cerimonia", "Festa"],
    }

    por_path = AUDIO._manifest_fala(vibe)

    assert set(por_path) == {
        AUDIO._norm("F:/brutos/A.mov"), AUDIO._norm("F:/brutos/B.mov")}


def test_audio_preserva_legado_sem_manifesto_de_movimento(tmp_path):
    legado = tmp_path / "fala_legada.json"
    legado.write_text(json.dumps({
        "originais": {"L": "F:/brutos/LEGADA.mov"},
        "takes": [{"src": "L", "in": 1, "out": 2, "pilha": "ouro"}],
    }), encoding="utf-8")

    por_path = AUDIO._manifest_fala({"decupagens": {"fala": str(legado)}})

    assert set(por_path) == {AUDIO._norm("F:/brutos/LEGADA.mov")}


def test_audio_materializa_fala_da_origem_quando_acervo_derivado_esta_ativo(tmp_path):
    origem = tmp_path / "ACERVO_evento_manifest.json"
    origem.write_text(json.dumps({
        "sequencia": {"fps": 30},
        "originais": {"A": "F:/brutos/A.mov"},
        "takes": [{"src": "A", "in": 1, "out": 3, "pilha": "ouro"}],
        "lixo": [],
        "anotacoes": {"fala": {
            "originais": {"A": "F:/brutos/A.mov"},
            "takes": [{"src": "A", "in": 1.2, "out": 2.4, "pilha": "ouro"}],
        }},
    }), encoding="utf-8")
    derivado = tmp_path / "ACERVO_assunto_manifest.json"
    derivado.write_text(json.dumps({
        "derivado_assunto": True,
        "assunto_uuid": "11111111-1111-4111-8111-111111111111",
        "referencias": [{
            "eventoIdOrigem": "evento-a", "orig": "F:/brutos/A.mov",
            "inFrame": 30, "manifestoOrigem": origem.name,
        }],
        "takes": [], "lixo": [],
    }), encoding="utf-8")

    por_path = AUDIO._manifest_fala({
        "decupagens": {"movimento": str(derivado)},
    })

    assert por_path == {
        AUDIO._norm("F:/brutos/A.mov"): [(1.2, 2.4)],
    }


def test_fluxo_prefere_fala_embutida_do_acervo_ativo_ao_legado(tmp_path):
    movimento = tmp_path / "ACERVO_cerimonia_manifest.json"
    movimento.write_text(json.dumps({
        "takes": [], "lixo": [],
        "anotacoes": {"fala": {"takes": [{"texto": "fala deste acervo"}]}}
    }), encoding="utf-8")
    legado = tmp_path / "DECUPADO_FALA_manifest.json"
    legado.write_text(json.dumps({"takes": [{"texto": "fala velha"}]}), encoding="utf-8")
    fluxo = Path(__file__).resolve().parents[2] / "extension-vibe" / "js" / "v4" / "fluxo.js"
    harness = r'''
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const VIBE = {
  estacoes:{}, ui:{}, icons:{}, estado:{}, fila:{}, proxyVigia:{}, briefing:{},
  env:{fs:fs, join:path.join},
  ponte:{CANCELADO:{}, pastaTrabalho:function(){return process.argv[4];},
    lerMemoria:function(){return {decupagens:{movimento:process.argv[2],fala:process.argv[3]}};}}
};
const context = {window:{VIBE:VIBE}, document:{}, console:console, Promise:Promise,
  JSON:JSON, Object:Object, Array:Array, Number:Number, String:String, Boolean:Boolean,
  Math:Math, Date:Date, RegExp:RegExp, Error:Error, isFinite:isFinite,
  parseInt:parseInt, parseFloat:parseFloat, setTimeout:function(){return 0;},
  clearTimeout:function(){}, setInterval:function(){return 0;}, clearInterval:function(){}};
let source = fs.readFileSync(process.argv[1], "utf8");
source = source.replace("  // Fase 3 (spec 2026-07-20-eventos-na-aba-takes",
  "  VIBE.__testFalaManifest = _falaManifest;\n  // Fase 3 (spec 2026-07-20-eventos-na-aba-takes");
vm.createContext(context);
vm.runInContext(source, context, {filename:process.argv[1]});
const info = context.window.VIBE.__testFalaManifest();
assert.strictEqual(info.manifest.takes[0].texto, "fala deste acervo");
'''

    resultado = subprocess.run(
        ["node", "-e", harness, str(fluxo), str(movimento), str(legado), str(tmp_path)],
        cwd=Path(__file__).resolve().parents[2], capture_output=True, text=True,
        encoding="utf-8", timeout=30,
    )

    assert resultado.returncode == 0, resultado.stderr


def test_fallback_legado_pode_ser_consumido_uma_unica_vez(tmp_path):
    legado = tmp_path / "DECUPADO_FALA_manifest.json"
    legado.write_text(json.dumps({"takes": [{"src": "A", "texto": "legado"}]}), encoding="utf-8")

    assert AS.fala_do_acervo(_movimento(), str(tmp_path), {"fala": legado.name},
                             permitir_legado=False) is None


def test_publicar_fala_embute_no_mesmo_manifesto_atomicamente(tmp_path):
    caminho = tmp_path / "ACERVO_cerimonia_manifest.json"
    caminho.write_text(json.dumps(_movimento()), encoding="utf-8")
    fala = {"sequencia": {"fps": 30}, "originais": {"A": "F:/brutos/A.mov"},
            "takes": [{"src": "A", "in": 1, "out": 2, "texto": "sim"}], "lixo": []}

    salvo = AS.publicar_fala(str(caminho), fala)

    disco = json.loads(caminho.read_text(encoding="utf-8"))
    assert salvo["anotacoes"]["fala"] == fala
    assert disco["anotacoes"]["fala"] == fala
    assert disco["takes"] == _movimento()["takes"]
    assert not list(tmp_path.glob("*.tmp"))


@pytest.mark.parametrize("manifesto,mensagem", [
    (_movimento(estado="pendente"), "Faça o Movimento primeiro."),
    (_movimento(takes=[], lixo=[]), "O Movimento terminou mas não achou take nesta seleção. Reveja a seleção ou refaça o Movimento."),
])
def test_assunto_recusa_sem_movimento_valido_com_mensagem_honesta(manifesto, mensagem):
    with pytest.raises(AS.ErroEtapaAcervo, match=mensagem):
        AS.validar_assunto(manifesto)


def test_assunto_aceita_item_no_lixo_e_busca_zero_e_sucesso():
    contagem = AS.validar_assunto(_movimento(takes=[], lixo=[{"src": "A", "in": 1, "out": 2}]))
    assert contagem == 1
    assert AS.resumo_assunto("Carlos", 3, 0) == "Procurei em 3 takes, não achei Carlos."
    assert AS.resumo_assunto("Carlos", 3, 2) == "Encontrei 2 candidato(s) para Carlos."


def test_busca_assunto_do_acervo_chama_p3_so_depois_do_gate(tmp_path, monkeypatch):
    caminho = tmp_path / "ACERVO_cerimonia_manifest.json"
    caminho.write_text(json.dumps(_movimento(takes=[], lixo=[{"src": "A", "in": 1, "out": 2}])), encoding="utf-8")
    chamadas = []
    evento_id = str(caminho.resolve()).replace("\\", "/")
    if sys.platform != "darwin":
        evento_id = evento_id.lower()

    class P3:
        @staticmethod
        def buscar(pedido):
            chamadas.append(pedido)
            return {"candidatos": [{"eventoId":evento_id, "manifesto":str(caminho),
                    "orig":"F:/brutos/A.mov", "inFrame":30, "outFrame":60, "score":.8}],
                    "referencias_sha256":["a" * 64], "modelo":{"id":"m"}}

        @staticmethod
        def decidir(pedido):
            chamadas.append(pedido)
            return {"assunto_uuid":"u1", "acervo":None, "ativado":False}

    monkeypatch.setattr(AS, "_p3", lambda: P3)
    resultado = AS.buscar_assunto(str(caminho), {"nome": "Carlos", "modo": "parecido"})

    assert chamadas[0]["eventos"] == [{"eventoId": evento_id, "manifesto": str(caminho)}]
    assert chamadas[1]["decisoes"] == []
    assert chamadas[1]["pastaProjeto"] == str(tmp_path)
    assert resultado["assunto_uuid"] == "u1"
    assert resultado["mensagem"] == "Encontrei 1 candidato(s) para Carlos."


def test_busca_zero_nao_cria_anotacao_nem_acervo(tmp_path, monkeypatch):
    caminho = tmp_path / "ACERVO_vazio_busca_manifest.json"
    caminho.write_text(json.dumps(_movimento()), encoding="utf-8")

    class P3:
        buscar = staticmethod(lambda pedido: {"candidatos": [], "referencias_sha256":["a" * 64]})
        decidir = staticmethod(lambda pedido: pytest.fail("zero candidatos não deve criar assunto/acervo"))

    monkeypatch.setattr(AS, "_p3", lambda: P3)
    resultado = AS.buscar_assunto(str(caminho), {"nome":"Bolo", "modo":"parecido"})
    assert resultado["mensagem"] == "Procurei em 1 takes, não achei Bolo."


def test_cli_absoluto_importa_motor_p3_fora_da_raiz_como_no_premiere(tmp_path):
    manifesto = tmp_path / "ACERVO_teste_manifest.json"
    manifesto.write_text(json.dumps(_movimento()), encoding="utf-8")
    entrada = tmp_path / "pedido.json"
    entrada.write_text(json.dumps({
        "manifesto": str(manifesto), "nome": "Pessoa", "modo": "pessoa", "fotos": []
    }), encoding="utf-8")
    script = Path(AS.__file__).resolve()

    processo = subprocess.run(
        [sys.executable, str(script), "buscar", "--entrada", str(entrada)],
        cwd=tmp_path, capture_output=True, text=True, check=False,
    )

    assert processo.returncode != 0
    assert "busca por pessoa" in processo.stderr
    assert "ModuleNotFoundError" not in processo.stderr


def test_janelas_da_selecao_limitam_fala_por_fonte_sem_ler_o_arquivo_inteiro():
    fontes = AS.fontes_para_fala({"clipes": [
        {"fonteId": "A", "original": "F:/brutos/A.mov", "proxy": "P:/A.mov",
         "janelas": [{"in": 2, "out": 4}, {"in": 7, "out": 8}]},
    ]})

    assert fontes == [{"id": "A", "original": "F:/brutos/A.mov", "analise": "P:/A.mov",
                       "janelas": [{"in": 2.0, "out": 4.0}, {"in": 7.0, "out": 8.0}]}]
