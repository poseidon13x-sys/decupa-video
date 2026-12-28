# -*- coding: utf-8 -*-
"""O livro-razão do painel deduplica registros retomados pelo mesmo job."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
CUSTOS = RAIZ / "extension-vibe" / "js" / "v4" / "custos.js"


def test_registro_idempotente_nao_duplica_custo_de_job_retomado():
    harness = r'''
const assert=require("assert"),fsNode=require("fs"),vm=require("vm");
const arquivos={};
const fs={
  existsSync:p=>Object.prototype.hasOwnProperty.call(arquivos,p),
  readFileSync:p=>arquivos[p],
  appendFileSync:function(p,conteudo){arquivos[p]=String(arquivos[p]||"")+String(conteudo);}
};
const VIBE={config:{PROJECT:"C:/PROJETO"},env:{isCEP:true,fs:fs},
  ponte:{projetoInfo:()=>Promise.resolve({nome:"Projeto teste"})}};
const sandbox={window:{VIBE:VIBE},console:console,Promise:Promise,JSON:JSON,Object:Object,
  Array:Array,Number:Number,String:String,Math:Math,Date:Date,Error:Error,isFinite:isFinite};
vm.createContext(sandbox);
vm.runInContext(fsNode.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
(async function(){
  const entrada={ferramenta:"transicao_ia",modelo:"video/teste",unidade:"usd",
    valor:0.25,estimado:false,projeto:"projeto-A",
    idempotencyKey:"transicao_ia:projeto-a:job-1"};
  assert.strictEqual(await VIBE.custos.registrar(entrada),true);
  assert.strictEqual(await VIBE.custos.registrar(entrada),true,
    "repetir uma operação já gravada continua sendo sucesso idempotente");
  const linhas=arquivos["C:/PROJETO/custos.jsonl"].trim().split(/\r?\n/);
  assert.strictEqual(linhas.length,1,"o mesmo job não pode ser cobrado duas vezes no livro-razão");
  assert.strictEqual(JSON.parse(linhas[0]).idempotencyKey,entrada.idempotencyKey);
  assert.strictEqual(JSON.parse(linhas[0]).projeto,"projeto-A",
    "o job precisa manter o dono capturado mesmo se o projeto visível mudar");
})().catch(function(e){console.error(e);process.exitCode=1;});
'''
    resultado = subprocess.run(
        ["node", "-e", harness, str(CUSTOS)],
        cwd=RAIZ,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert resultado.returncode == 0, resultado.stderr
