"""F9/T62: ditado local do pedido do Diretor."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_cli_transforma_segmentos_do_transcritor_de_fala_em_pedido(monkeypatch, tmp_path):
    from brain.narrativa import transcrever_pedido_cli as cli

    wav = tmp_path / "pedido.wav"
    wav.write_bytes(b"RIFF")
    chamado = {}

    def transcrever_falso(caminho, modelo, pasta):
        chamado.update(caminho=caminho, modelo=modelo, pasta=pasta)
        return {"segmentos": [
            {"text": "  Faça um filme emocional "},
            {"text": " com cortes rápidos.  "},
        ]}

    monkeypatch.setattr(cli, "transcrever", transcrever_falso)
    resumo = cli.transcrever_pedido(str(wav), "large-v3")
    assert resumo["texto"] == "Faça um filme emocional com cortes rápidos."
    assert resumo["segmentos"] == 2
    assert chamado == {
        "caminho": str(wav),
        "modelo": "large-v3",
        "pasta": tmp_path,
    }


def test_wav_do_painel_tem_cabecalho_pcm_e_amostras():
    harness = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const VIBE={estacoes:{},views:{},config:{PROJECT:"C:/VIBE"},ui:{},icons:{},
  estado:{},fila:{},proxyVigia:{},briefing:{},env:{},ponte:{CANCELADO:{}}};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,
  String,Boolean,Math,Date,RegExp,Error,ArrayBuffer,DataView,Float32Array,Uint8Array,
  isFinite,parseInt,parseFloat,setTimeout:function(){return 0;},clearTimeout:function(){},
  setInterval:function(){return 0;},clearInterval:function(){}};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context,{filename:process.argv[1]});
const wav=context.window.VIBE.diretorVozUI.wav([
  new Float32Array([-1,-0.5,0,0.5,1])
],48000);
const view=new DataView(wav);
function texto(inicio,n){let s="";for(let i=0;i<n;i++){s+=String.fromCharCode(view.getUint8(inicio+i));}return s;}
assert.strictEqual(texto(0,4),"RIFF");
assert.strictEqual(texto(8,4),"WAVE");
assert.strictEqual(view.getUint16(20,true),1);
assert.strictEqual(view.getUint16(22,true),1);
assert.strictEqual(view.getUint32(24,true),48000);
assert.strictEqual(view.getUint16(34,true),16);
assert.strictEqual(view.getUint32(40,true),10);
assert.strictEqual(wav.byteLength,54);
'''
    subprocess.run(
        ["node", "-e", harness, str(FLUXO)], cwd=ROOT,
        check=True, capture_output=True, text=True,
    )


def test_botao_grava_transcreve_localmente_e_preenche_o_mesmo_campo():
    js = FLUXO.read_text(encoding="utf-8")
    assert '"Falar pedido"' in js
    assert 'icone: "fala"' in js
    assert "getUserMedia" in js
    assert 'ponte.BRAIN + "/narrativa/transcrever_pedido_cli.py"' in js
    assert "venv: true" in js
    assert "pedidoInput.value = texto" in js
    assert "d.textoPedido = texto" in js
    assert "d.textoPedidoConfirmado = \"\"" in js

