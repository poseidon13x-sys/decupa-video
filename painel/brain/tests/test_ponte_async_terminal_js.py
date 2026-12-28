"""CPA-002/003: resultado Python tem dono e cancelamento tem terminal unico."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
PONTE_JS = ROOT / "extension-vibe" / "js" / "v4" / "ponte.js"


HARNESS = r"""
const assert = require("assert"), fsReal = require("fs"), vm = require("vm"), EventEmitter = require("events");
const codigo = fsReal.readFileSync(process.argv[1], "utf8");

function ambiente() {
  let host = {path:"C:/A/a.prproj", documentID:"doc-a"}, vivo = true, killCallback = null;
  const arquivos = {}, filhos = [];
  const fakeFs = {
    mkdirSync:function () {}, existsSync:function (p) { return Object.prototype.hasOwnProperty.call(arquivos,p); },
    writeFileSync:function (p,d) { arquivos[p]=String(d); }, readFileSync:function (p) { return arquivos[p]; },
    unlinkSync:function (p) { delete arquivos[p]; }, readdirSync:function () { return []; },
    statSync:function () { throw new Error("ENOENT"); }, appendFileSync:function () {}
  };
  const cp = {
    spawn:function () {
      const filho = new EventEmitter(); filho.pid = 7070 + filhos.length; filho.exitCode = null; filho.signalCode = null;
      filho.stdout = new EventEmitter(); filho.stderr = new EventEmitter(); filho.kill = function () { vivo = false; };
      filhos.push(filho); return filho;
    },
    exec:function (_cmd, _opts, cb) {
      if (typeof _opts === "function") { cb = _opts; }
      killCallback = cb; return {};
    },
    execSync:function () { vivo = false; return ""; }
  };
  const toasts = [];
  const VIBE = {
    env:{fs:fakeFs,path:{},isCEP:true,isMac:false,
      cep:{evalScript:function (_s, cb) { cb("OK " + JSON.stringify(host)); }},
      join:function () { return Array.prototype.slice.call(arguments).join("/"); },
      dirname:function (p) { return String(p).replace(/\/[^/]*$/, ""); }},
    config:{TMP:"/tmp",JSX:"/jsx",BRAIN:"/brain",VENV_PY:"python",PY_MAIN:"python",PY_MAIN_ARGS:[]},
    estado:{dados:function () { return {}; },patch:function () {},definirProjeto:function () {}},
    ui:{toast:function (msg,tipo) { toasts.push({msg:String(msg),tipo:tipo}); }}
  };
  const window = {VIBE:VIBE,cep_node:{require:function () { return cp; }},addEventListener:function () {}};
  window.window=window;
  const contexto = {window:window,localStorage:{getItem:function () { return null; },setItem:function () {}},
    process:{env:{},kill:function () { if (vivo) { return; } const e=new Error("ESRCH"); e.code="ESRCH"; throw e; }},
    Promise:Promise,setTimeout:setTimeout,clearTimeout:clearTimeout,console:console,Date:Date,JSON:JSON,
    Object:Object,Array:Array,Number:Number,String:String,Error:Error,Math:Math,isFinite:isFinite};
  vm.createContext(contexto); vm.runInContext(codigo, contexto, {filename:process.argv[1]});
  return {VIBE:VIBE, filhos:filhos, toasts:toasts,
    trocar:function () { host={path:"C:/B/b.prproj",documentID:"doc-b"}; return VIBE.ponte.projetoInfo(); },
    confirmarKill:function () { if (killCallback) { killCallback(null); } }, matar:function () { vivo=false; }};
}
async function drenar() { for (let i=0;i<12;i+=1) { await Promise.resolve(); } }

(async function () {
  const troca = ambiente(), V = troca.VIBE;
  await V.ponte.projetoInfo();
  let progresso = 0, consumidor = 0, erroTroca = null;
  const trabalho = V.ponte.rodarPython("/brain/tarefa.py", [], function () { progresso += 1; }, {});
  trabalho.then(function () { consumidor += 1; }, function (e) { erroTroca = e; });
  await troca.trocar();
  const filho = troca.filhos[0];
  filho.stdout.emit("data", Buffer.from("PROGRESS 1/1 pronto\nRESUMO {\"ok\":true}\n"));
  filho.exitCode = 0; filho.emit("close", 0); await drenar();
  assert.strictEqual(progresso, 0, "progresso de A nao pinta B");
  assert.strictEqual(consumidor, 0, "consumidor nao recebe sucesso velho");
  assert.ok(erroTroca && /projeto.*mudou|outro projeto/i.test(String(erroTroca.message || erroTroca)));

  const cancela = ambiente(), P = cancela.VIBE.ponte;
  await P.projetoInfo();
  let sucessoTardio = 0, terminal = null;
  const promessa = P.rodarPython("/brain/tarefa.py", [], function () {}, {});
  promessa.then(function () { sucessoTardio += 1; }, function (e) { terminal = e; });
  const confirmacao = P.cancelar();
  assert.ok(confirmacao && typeof confirmacao.then === "function", "cancelar precisa expor confirmacao terminal");
  assert.strictEqual(P.ocupado(), true);
  const recusado = await P.rodarPython("/brain/outra.py", [], function () {}, {}).then(
    function () { return false; }, function () { return true; });
  assert.strictEqual(recusado, true, "segundo processo nao inicia durante cancelamento");
  cancela.matar(); cancela.confirmarKill();
  const estadoCancelamento = await confirmacao;
  await drenar();
  assert.strictEqual(estadoCancelamento.confirmado, true);
  assert.strictEqual(P.ocupado(), false);
  assert.strictEqual(terminal, P.CANCELADO, "a promessa original recebe o terminal cancelado");
  const antigo = cancela.filhos[0]; antigo.exitCode = 0; antigo.emit("close", 0); await drenar();
  assert.strictEqual(sucessoTardio, 0, "close tardio nao promove sucesso");
})().catch(function (erro) { console.error(erro.stack || erro); process.exitCode=1; });
"""


def test_ponte_recusa_resultado_velho_e_sincroniza_terminal_do_cancelamento():
    proc = subprocess.run(
        ["node", "-e", HARNESS, str(PONTE_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert proc.returncode == 0, proc.stderr

