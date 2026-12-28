"""Contratos P1-A: seleção exata antes do futuro commit editorial."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
LIVRE_JSX = ROOT / "jsx" / "livre.jsx"


def _node(script: str, source: Path) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["node", "-e", script, str(source)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def test_p1a_captura_a_sequencia_e_revalida_a_impressao_digital_fora_da_ativa():
    """A troca de sequencia ou de qualquer limite deve parar antes da edicao."""

    harness = r"""
const assert = require("assert").strict;
const fs = require("fs");
const vm = require("vm");
function collection(items, countName) {
  const out = {numItems: items.length};
  for (let i = 0; i < items.length; i += 1) out[i] = items[i];
  if (countName) out[countName] = items.length;
  return out;
}
function tempo(seconds, ticks) { return {seconds, ticks: String(ticks)}; }
function clip(options) {
  return {
    nodeId: options.itemId,
    isSelected: () => true,
    start: tempo(options.t0, options.t0Ticks), end: tempo(options.t1, options.t1Ticks),
    inPoint: tempo(options.srcIn, options.srcInTicks), outPoint: tempo(options.srcOut, options.srcOutTicks),
    projectItem: {
      nodeId: options.sourceId,
      getMediaPath: () => options.orig,
      hasProxy: () => false
    }
  };
}
const chosen = clip({itemId:"timeline-17", sourceId:"source-42", orig:"F:/Brutos/C0001.MP4",
  t0:10, t1:15, srcIn:2, srcOut:7, t0Ticks:1000, t1Ticks:1500, srcInTicks:200, srcOutTicks:700});
const capturedSequence = {sequenceID:"guid-capturada", videoTracks:collection([{clips:collection([chosen])}], "numTracks"),
  getSettings: () => ({videoFrameRate:{ticks:"100"}})};
const otherSequence = {sequenceID:"guid-outra", videoTracks:collection([], "numTracks")};
const project = {activeSequence:otherSequence, sequences:collection([otherSequence, capturedSequence], "numSequences")};
const context = {app:{project}, Math, Number, String, Object, JSON, Error, parseFloat, isNaN};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename:process.argv[1]});

project.activeSequence = capturedSequence;
const prepared = JSON.parse(context.livreDecupSelPreparar().replace(/^OK\s+/, ""));
assert.equal(prepared.sequenceGuid, "guid-capturada");
assert.equal(prepared.clips[0].id, "source-42");
assert.equal(prepared.clips[0].itemId, "timeline-17");
assert.deepEqual(JSON.parse(JSON.stringify(prepared.clips[0].fingerprint)), {
  track:0, timelineInTicks:"1000", timelineOutTicks:"1500", mediaInTicks:"200", mediaOutTicks:"700",
  orig:"F:/Brutos/C0001.MP4", id:"source-42", itemId:"timeline-17"
});

project.activeSequence = otherSequence;
const valid = JSON.parse(context.livreDecupSelRevalidar(JSON.stringify(prepared)).replace(/^OK\s+/, ""));
assert.equal(valid.sequenceGuid, "guid-capturada", "a revalidacao reencontra a sequencia pelo GUID");
assert.equal(valid.clips, 1);

chosen.outPoint = tempo(8, 800);
const changed = context.livreDecupSelRevalidar(JSON.stringify(prepared));
assert.match(changed, /^ERRO .*sele[cç][aã]o mudou/i);
assert.match(changed, /timeline n[aã]o foi alterada/i);
"""
    completed = _node(harness, LIVRE_JSX)
    assert completed.returncode == 0, completed.stdout + completed.stderr


# O contrato P1-A do lado UXP foi APOSENTADO em 26/08/2026.
# O `test_p1a_fundacao_uxp_revalida_antes_de_uma_unica_execute_transaction`
# exigia um `VIBEDecupSelTransaction` dentro de `helper-uxp/fonte/ponte-speedramp.js`.
# O produto seguiu o caminho oposto de propósito: o helper UXP foi reduzido ao
# speed ramp, e hoje a VERDADE é `test_uxp_helper_ponte_minima.py::
# test_ponte_nao_anuncia_nem_processa_rotas_fora_do_speed_ramp`, que exige que
# esse mesmo handler NÃO exista na ponte. Dois vigias pedindo o contrário um do
# outro: ficou o novo. A revalidação da seleção no lado ExtendScript
# (`jsx/livre.jsx`) continua coberta pelo teste acima.
