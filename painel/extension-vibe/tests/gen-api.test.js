"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");
var carregarVibe = H.carregarVibe;
var mundo = carregarVibe(["gen-prompt.js", "gen-api.js"]);
var A = mundo.VIBE.gen.api;

function fake(respostas) {
  var chamadas = [];
  var request = async function (opts) {
    chamadas.push(opts);
    var r = respostas[chamadas.length - 1] || { status: 200, json: {} };
    return r;
  };
  return { chamadas: chamadas, request: request };
}

test("listarModelosVideo: URL, auth e retorno", async function () {
  var f = fake([{ status: 200, json: { data: [{ id: "google/veo-3.1", pricing_skus: {} }] } }]);
  var c = A.criarCliente({ apiKey: "sk-test", request: f.request });
  var modelos = await c.listarModelosVideo();
  assert.equal(f.chamadas[0].url, "https://openrouter.ai/api/v1/videos/models");
  assert.equal(f.chamadas[0].headers.Authorization, "Bearer sk-test");
  assert.equal(modelos[0].id, "google/veo-3.1");
});

test("listarModelosVisao filtra input image + output text", async function () {
  var f = fake([{ status: 200, json: { data: [
    { id: "visao", architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, pricing: {} },
    { id: "so-texto", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: {} },
    { id: "gera-imagem", architecture: { input_modalities: ["text"], output_modalities: ["image"] }, pricing: {} }
  ] } }]);
  var c = A.criarCliente({ apiKey: "k", request: f.request });
  var modelos = await c.listarModelosVisao();
  assert.deepEqual(modelos.map(function (m) { return m.id; }), ["visao"]);
});

test("promptAutomatico envia contexto de movimento rotulado e devolve três candidatos validados", async function () {
  var plano = {
    analysis: { take_a_motion: "forward", take_b_motion: "forward", visual_bridge: "doorway", continuity_risks: [] },
    candidates: [
      { style: "match_move", family: "natural_wipe", title: "Match", prompt: "Continuous one-take lateral tracking move. The camera follows the subject to the right, passes fully behind a foreground person for a natural occlusion, then emerges at matching speed and height before settling precisely on the centered subject in the closing composition.", negative_prompt: "hard cut, warped faces", score: 80, reason: "Matches direction." },
      { style: "creative_travel", family: "through_object", title: "Travel", prompt: "Continuous one-take flying-camera move. The camera accelerates through the central doorway as it completely fills the lens, emerges in the destination space with uninterrupted forward momentum, then decelerates along the center aisle and lands precisely with the stage centered in the closing composition.", negative_prompt: "hard cut, unstable geometry", score: 94, reason: "Uses a physical opening." },
      { style: "higgsfield_energy", family: "fpv_hyperlapse", title: "Energy", prompt: "Continuous one-take FPV hyperlapse. The camera races down the aisle with strong foreground parallax, banks through the dark entrance at peak speed, bursts into the destination hall, then brakes sharply and resolves crystal-clear with the stage centered exactly in the final composition.", negative_prompt: "hard cut, camera reset", score: 88, reason: "Strong depth supports speed." }
    ]
  };
  var f = fake([{ status: 200, json: { choices: [{ message: { content: "```json\n" + JSON.stringify(plano) + "\n```" } }], usage: { prompt_tokens: 1800, completion_tokens: 500 } } }]);
  var c = A.criarCliente({ apiKey: "k", request: f.request });
  var r = await c.promptAutomatico({
    modelo: "google/gemini-2.5-flash",
    modeloVideo: "kwaivgi/kling-v3.0-std", duracao: 5, aspecto: "9:16",
    framesInB64: ["A1", "A2", "A3"], framesOutB64: ["B1", "B2", "B3"]
  });
  var body = f.chamadas[0].body;
  assert.equal(f.chamadas[0].url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(body.model, "google/gemini-2.5-flash");
  assert.equal(body.messages[0].role, "system");
  var conteudo = body.messages[1].content;
  var imagens = conteudo.filter(function (p) { return p.type === "image_url"; });
  assert.equal(imagens.length, 6);
  assert.ok(imagens[0].image_url.url.startsWith("data:image/png;base64,A1"));
  assert.ok(imagens[5].image_url.url.startsWith("data:image/png;base64,B3"));
  assert.match(conteudo.filter(function (p) { return p.type === "text"; }).map(function (p) { return p.text; }).join(" "), /TAKE A.*1\/3.*TAKE B.*3\/3/s);
  assert.equal(r.candidatos.length, 3);
  assert.equal(r.escolhido.style, "creative_travel");
  assert.equal(r.prompt, r.escolhido.prompt);
  assert.equal(r.usage.completion_tokens, 500);
});

test("criarVideo: payload de transição com first+last frame", async function () {
  var f = fake([{ status: 202, json: { id: "abc", status: "pending" } }]);
  var c = A.criarCliente({ apiKey: "k", request: f.request });
  var r = await c.criarVideo({ modelo: "alibaba/wan-2.7", prompt: "p", pngInB64: "X", pngOutB64: "Y", duracao: 4, resolucao: "1080p" });
  var body = f.chamadas[0].body;
  assert.equal(f.chamadas[0].method, "POST");
  assert.equal(f.chamadas[0].url, "https://openrouter.ai/api/v1/videos");
  assert.equal(body.model, "alibaba/wan-2.7");
  assert.equal(body.duration, 4);
  assert.equal(body.resolution, "1080p");
  assert.equal(body.generate_audio, false);
  assert.deepEqual(body.frame_images.map(function (fi) { return fi.frame_type; }), ["first_frame", "last_frame"]);
  assert.ok(body.frame_images[0].image_url.url.endsWith("X"));
  assert.equal(r.id, "abc");
});

test("criarVideo aplica negativePrompt do Veo somente quando catálogo declara suporte", async function () {
  var f = fake([{ status: 202, json: { id: "veo", status: "pending" } }]);
  var c = A.criarCliente({ apiKey: "k", request: f.request });
  await c.criarVideo({
    modelo: "google/veo-3.1-lite", prompt: "p", negativePrompt: "hard cut, warped faces",
    pngInB64: "X", pngOutB64: "Y", duracao: 4, resolucao: "720p", aspecto: "9:16",
    modeloMeta: { allowed_passthrough_parameters: ["negativePrompt", "enhancePrompt"] }
  });
  var body = f.chamadas[0].body;
  assert.equal(body.aspect_ratio, "9:16");
  assert.equal(body.provider.options["google-vertex"].parameters.negativePrompt, "hard cut, warped faces");
  // Vivido 06/08: a Vertex recusa a geração inteira com "Veo 3 prompt
  // enhancement cannot be disabled" — mesmo com o catálogo listando
  // enhancePrompt como passthrough permitido. Nunca mais enviar.
  assert.equal(body.provider.options["google-vertex"].parameters.enhancePrompt, undefined);
});

test("criarVideo não inventa provider options para modelo sem slug seguro", async function () {
  var f = fake([{ status: 202, json: { id: "k", status: "pending" } }]);
  var c = A.criarCliente({ apiKey: "k", request: f.request });
  await c.criarVideo({
    modelo: "kwaivgi/kling-v3.0-std", prompt: "p", negativePrompt: "hard cut",
    pngInB64: "X", pngOutB64: "Y", duracao: 5, resolucao: "720p",
    modeloMeta: { allowed_passthrough_parameters: ["negative_prompt"] }
  });
  assert.equal("provider" in f.chamadas[0].body, false);
});

test("erro >=400 vira Error com status e mensagem da API", async function () {
  var f = fake([{ status: 402, json: { error: { message: "Insufficient credits" } } }]);
  var c = A.criarCliente({ apiKey: "k", request: f.request });
  await assert.rejects(function () { return c.listarModelosVideo(); }, function (e) { return e.status === 402 && /Insufficient credits/.test(e.message); });
});

test("baixarVideo grava buffer no destino (criando pasta)", async function () {
  var f = fake([{ status: 200, buffer: Buffer.from("MP4!") }]);
  var c = A.criarCliente({ apiKey: "k", request: f.request, fs: fs });
  var raizTemp = fs.mkdtempSync(path.join(H.RAIZ, ".tmp-gen-api-"));
  var destino = path.join(raizTemp, "sub", "video.mp4");
  try {
    await c.baixarVideo("https://openrouter.ai/api/v1/videos/abc/content", destino);
    assert.equal(fs.readFileSync(destino, "utf8"), "MP4!");
    assert.equal(f.chamadas[0].binario, true);
  } finally {
    fs.rmSync(raizTemp, { recursive: true, force: true });
  }
});
