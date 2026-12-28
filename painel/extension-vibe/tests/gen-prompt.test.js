"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var carregarVibe = require("./_carregar-vibe").carregarVibe;
var P = carregarVibe(["gen-prompt.js"]).VIBE.gen.prompt;

function planoValido() {
  return {
    analysis: {
      take_a_motion: 'forward movement toward the center',
      take_b_motion: 'forward movement resolving on the stage',
      visual_bridge: 'a dark doorway aligned with the stage screen',
      continuity_risks: ['crowded scene', 'visible text'],
    },
    candidates: [
      {
        style: 'match_move',
        family: 'natural_wipe',
        title: 'Directional match through a foreground guest',
        prompt: 'Continuous one-take lateral tracking move to the right. The camera follows the existing motion, passes fully behind a foreground guest for a natural lens occlusion, then emerges at the same height and speed in the next space, decelerating smoothly and landing with the stage centered in the exact closing composition.',
        negative_prompt: 'hard cut, warped faces, duplicated people, melted text',
        score: 82,
        reason: 'The shared lateral direction hides the scene change inside a physical occlusion.',
      },
      {
        style: 'creative_travel',
        family: 'through_object',
        title: 'Doorway flight',
        prompt: 'Continuous one-take flying-camera move. The camera accelerates toward the dark doorway, threads between foreground tables and passes completely through the opening as it fills the lens. It emerges inside the destination hall with uninterrupted forward momentum, skims above the center aisle, then eases to a precise stop with the stage matching the supplied closing composition.',
        negative_prompt: 'hard cut, random transformation, unstable geometry, duplicated people',
        score: 91,
        reason: 'The doorway provides a believable spatial bridge and a clean moment of full occlusion.',
      },
      {
        style: 'higgsfield_energy',
        family: 'fpv_hyperlapse',
        title: 'FPV hyperlapse rush',
        prompt: 'Continuous one-take FPV hyperlapse. The camera launches down the central aisle, banking tightly around chairs while foreground guests streak past with strong parallax. It dives through the dark entrance at peak speed, bursts into the destination hall and races forward before braking sharply, resolving crystal-clear with the stage centered exactly in the final composition.',
        negative_prompt: 'hard cut, camera reset, chaotic warping, duplicated people, melted text',
        score: 88,
        reason: 'Strong depth and a centered destination support a fast forward journey.',
      },
    ],
  };
}

test('instruction requires motion analysis, three styles, and bans lazy transitions', () => {
  const texto = P.instrucaoDiretor({ modeloVideo: 'kwaivgi/kling-v3.0-std', duracao: 5, aspecto: '9:16' });
  assert.match(texto, /match_move/);
  assert.match(texto, /creative_travel/);
  assert.match(texto, /higgsfield_energy/);
  assert.match(texto, /fade|cross-dissolve/i);
  assert.match(texto, /camera path|spatial path/i);
  assert.match(texto, /JSON/i);
});

test('normalizes fenced JSON, validates, and ranks candidates', () => {
  const bruto = `\n\`\`\`json\n${JSON.stringify(planoValido())}\n\`\`\`\n`;
  const plano = P.normalizarPlano(bruto, { modeloVideo: 'kwaivgi/kling-v3.0-std', duracao: 5 });
  assert.deepEqual(plano.candidates.map(c => c.style).sort(), ['creative_travel', 'higgsfield_energy', 'match_move']);
  assert.equal(plano.candidates.length, 3);
  assert.ok(plano.candidates.every(c => c.quality_score >= 0 && c.quality_score <= 100));
  assert.equal(P.selecionarCandidato(plano, 'creative_travel').style, 'creative_travel');
  assert.equal(P.selecionarCandidato(plano, 'auto').style, 'creative_travel');
});

test('rejects generic fade/glitch candidate without physical route', () => {
  const ruim = {
    style: 'creative_travel', family: 'generic', title: 'Smooth transition',
    prompt: 'A smooth cinematic transition gradually fades and glitches from one scene into another.',
    negative_prompt: '', score: 99, reason: 'Looks cinematic.',
  };
  assert.throws(() => P.validarCandidato(ruim, P.perfilDoModelo('kwaivgi/kling-v3.0-std')), /fade|glitch|route|motion/i);
  assert.throws(() => P.validarCandidato({
    ...ruim,
    prompt: 'Continuous one-take camera push through a doorway that morphs the room into another scene before the camera emerges and lands precisely on the final composition with a smooth physical route.',
  }, P.perfilDoModelo('kwaivgi/kling-v3.0-std')), /morph/i);
});

test('keeps the full plan when a physical route uses words outside the local dictionary', () => {
  const bruto = planoValido();
  bruto.candidates[0] = {
    ...bruto.candidates[0],
    score: 82,
    prompt: 'Continuous one-take lateral camera tracking to the right, preserving the existing speed and height. A structural column progressively fills the lens, concealing the location change. The view returns with matching momentum, then settles smoothly with the performer centered in the exact closing composition.',
    reason: 'The column hides the location change while the lateral movement remains continuous.',
  };

  const plano = P.normalizarPlano(bruto, { modeloVideo: 'kwaivgi/kling-v3.0-std', duracao: 5 });
  const matchMove = P.selecionarCandidato(plano, 'match_move');

  assert.equal(plano.candidates.length, 3);
  assert.equal(matchMove.style, 'match_move');
  assert.ok(matchMove.quality_score < matchMove.score);
});

test('model profile adapts concision to selected video engine', () => {
  const kling = P.perfilDoModelo('kwaivgi/kling-v3.0-std');
  const veo = P.perfilDoModelo('google/veo-3.1');
  const seedance = P.perfilDoModelo('bytedance/seedance-2.0');
  assert.equal(kling.familia, 'kling');
  assert.equal(veo.familia, 'veo');
  assert.equal(seedance.familia, 'seedance');
  assert.ok(kling.maxPalavras < veo.maxPalavras);
});

test('frame key is stable and changes with endpoints or motion samples', () => {
  const a = { png: 'in.png', ticks: '100', amostras: ['in-1.png', 'in-2.png', 'in-3.png'] };
  const b = { png: 'out.png', ticks: '200', amostras: ['out-1.png', 'out-2.png', 'out-3.png'] };
  const chave = P.chaveDosFrames(a, b);
  assert.equal(chave, P.chaveDosFrames({ ...a }, { ...b }));
  assert.notEqual(chave, P.chaveDosFrames({ ...a, amostras: [...a.amostras, 'in-4.png'] }, b));
  assert.notEqual(chave, P.chaveDosFrames(a, { ...b, ticks: '201' }));
});

test('derives closest supported aspect ratio from sequence', () => {
  assert.equal(P.derivarAspecto(1080, 1920, ['16:9', '9:16']), '9:16');
  assert.equal(P.derivarAspecto(1920, 1080, ['16:9', '9:16']), '16:9');
  assert.equal(P.derivarAspecto(1000, 1000, ['16:9', '1:1']), '1:1');
  assert.equal(P.derivarAspecto(1080, 1920, []), null);
});

test('feedback learns taste only after enough explicit ratings', () => {
  assert.equal(P.resumirFeedback([{ promptEstilo: 'creative_travel', feedback: 'gostei' }]).favorita, null);
  const resumo = P.resumirFeedback([
    { promptEstilo: 'creative_travel', feedback: 'gostei' },
    { promptEstilo: 'creative_travel', feedback: 'gostei' },
    { promptEstilo: 'higgsfield_energy', feedback: 'nao_gostei' },
  ]);
  assert.equal(resumo.favorita, 'creative_travel');
  assert.match(resumo.contexto, /creative_travel: 2 liked/);
  assert.match(resumo.contexto, /higgsfield_energy: 0 liked, 1 disliked/);
});

test('taste never overrides a clearly more feasible candidate', () => {
  const plano = { candidates: [
    { style: 'match_move', quality_score: 95 },
    { style: 'creative_travel', quality_score: 90 },
    { style: 'higgsfield_energy', quality_score: 70 },
  ] };
  assert.equal(P.selecionarComPreferencia(plano, 'creative_travel').style, 'creative_travel');
  assert.equal(P.selecionarComPreferencia(plano, 'higgsfield_energy').style, 'match_move');
});
