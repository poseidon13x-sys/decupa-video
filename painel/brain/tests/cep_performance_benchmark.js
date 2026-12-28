const fs = require("fs");
const vm = require("vm");
const path = require("path");

const total = Math.max(1, Number(process.argv[2]) || 266);
const prontosIniciais = Math.max(0, Math.min(total,
  process.argv[3] === undefined ? total : Number(process.argv[3])));
const rootDir = path.resolve(__dirname, "..", "..");
const calls = { media: 0, proxy: 0, can: 0 };
const proxyState = Array.from({ length: total }, (_, i) => i < prontosIniciais);

function children(items) {
  const out = items.slice();
  out.numItems = out.length;
  return out;
}

function clip(i) {
  return {
    type: 1,
    nodeId: "c" + i,
    name: "C" + i + ".MP4",
    children: children([]),
    getMediaPath() { calls.media++; return "F:/B/C" + i + ".MP4"; },
    hasProxy() { calls.proxy++; return proxyState[i]; },
    canProxy() { calls.can++; return true; }
  };
}

const clips = Array.from({ length: total }, (_, i) => clip(i));
const bin = {
  type: 2,
  nodeId: "bin",
  name: "Compartimento",
  children: children(clips),
  getMediaPath() { calls.media++; return ""; }
};
const projectRoot = {
  type: 2,
  nodeId: "root",
  children: children([bin]),
  getMediaPath() { calls.media++; return ""; }
};

function Folder() {}
Folder.fs = "Windows";
Folder.myDocuments = { exists: false };
function File() {}

const context = {
  console,
  Folder,
  File,
  ProjectItemType: { BIN: 2 },
  app: { project: { rootItem: projectRoot, documentID: "benchmark-project" } },
  $: { global: {}, sleep() {} },
  CSXSEvent: function () {}
};
context.global = context;
vm.createContext(context);

const source = fs.readFileSync(path.join(rootDir, "jsx", "proxies.jsx"), "utf8")
  .replace(/^#target.*$/m, "");
vm.runInContext(source, context);
const raw = context.$.global.proxVarrerBin("bin", "1");
const payload = JSON.parse(String(raw).replace(/^OK\s+/, ""));
const firstCalls = { media: calls.media, proxy: calls.proxy, can: calls.can };
proxyState.fill(true);
calls.media = 0; calls.proxy = 0; calls.can = 0;
const repeatRaw = context.$.global.proxVarrerBin("bin", "0");
const repeatPayload = JSON.parse(String(repeatRaw).replace(/^OK\s+/, ""));

process.stdout.write(JSON.stringify({
  clips: total,
  calls: firstCalls,
  totalChamadas: firstCalls.media + firstCalls.proxy + firstCalls.can,
  payload,
  repeatCalls: calls,
  repeatPayload
}));
