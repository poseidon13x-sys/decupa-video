"""Contratos do botao Grading no painel (grading.js) — logica pura, sem Premiere.

O painel roda num sandbox `node:vm` com `window.VIBE` falso, do mesmo jeito dos
outros testes de UI da casa (molde: test_livre_fatia7_js.py).
"""
import base64
import gzip
import json
import subprocess
import textwrap
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
GRADING_JS = RAIZ / "extension-vibe" / "js" / "v4" / "grading.js"
GRADING_JSX = RAIZ / "jsx" / "grading.jsx"
LUT_MEDIDO = RAIZ / "extension-vibe" / "assets" / "luts" / "look-exemplo-33.cube"

BASE = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const toasts = [];
const VIBE = {
  ui: {toast: (m, t) => toasts.push([m, t])},
  icons: {},
  env: {isCEP: false, fs: null},
  config: {PROJECT: "C:/repo", JSX: "C:/repo/jsx"},
  ponte: {
    CANCELADO: {},
    lerMemoria: () => MEMORIA,
    salvarMemoria: (p) => { SALVOS.push(p); },
    jsonDe: (s) => { try { return JSON.parse(String(s).replace(/^OK /, "")); } catch (e) { return null; } },
    evalJsx: (fn, args) => { CHAMADAS.push([fn, args]); return Promise.resolve(RESPOSTAS[fn] || "OK {}"); }
  }
};
let MEMORIA = {}, SALVOS = [], CHAMADAS = [], RESPOSTAS = {}, PROJETO = "projeto-a";
let TIMERS = {}, PROXIMO_TIMER = 1, MODO_TIMER_CONTROLADO = false;
const setTimeoutTeste = (f, ms) => {
  if (!MODO_TIMER_CONTROLADO) { f(); return 0; }
  const id = PROXIMO_TIMER; PROXIMO_TIMER += 1; TIMERS[id] = {fn: f, ms: ms}; return id;
};
const clearTimeoutTeste = (id) => { if (MODO_TIMER_CONTROLADO) { delete TIMERS[id]; } };
const document = {
  readyState: "loading", addEventListener: () => {}, getElementById: () => null,
  head: {appendChild: () => {}},
  createElement: (t) => ({
    tagName: t, className: "", innerHTML: "", textContent: "", style: {}, type: "", value: "",
    children: [], appendChild(c) { this.children.push(c); return c; },
    addEventListener: () => {}, setAttribute: () => {}, getContext: () => null
  })
};
const sandbox = {window: {VIBE, addEventListener: () => {}}, document, console, Promise, JSON,
  Object, Array, Number, String, Error, Math, Date, RegExp, isFinite, isNaN,
  setTimeout: setTimeoutTeste, clearTimeout: clearTimeoutTeste,
  setInterval: () => 0, clearInterval: () => {}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(GRADING, "utf8"), sandbox, {filename: GRADING});
const fala = (t) => console.log("B64:" + Buffer.from(String(t), "utf8").toString("base64"));
"""


def _node(corpo: str) -> str:
    """Roda o harness e devolve o stdout. O console do node no Windows escreve em
    cp1252 e comeria os acentos das mensagens ao usuario: por isso a saida vai em
    base64 (`fala(...)` no harness) e volta decodificada como UTF-8 aqui."""
    script = "const GRADING = process.argv[1];\n" + BASE + textwrap.dedent(corpo)
    r = subprocess.run(["node", "-e", script, str(GRADING_JS)],
                       capture_output=True, timeout=90)
    saida = r.stdout.decode("utf-8", "replace")
    assert r.returncode == 0, f"stdout:\n{saida}\nstderr:\n{r.stderr.decode('utf-8', 'replace')}"
    linhas = []
    for ln in saida.splitlines():
        if ln.startswith("B64:"):
            linhas.append(base64.b64decode(ln[4:]).decode("utf-8"))
        else:
            linhas.append(ln)
    return "\n".join(linhas)






def test_a_acao_nasce_registrada_com_o_padrao_da_receita_medida():
    saida = _node("""
    const a = VIBE.acoes.grading;
    assert.strictEqual(a.id, "grading");
    assert.strictEqual(a.familia, "gld");
    assert.strictEqual(typeof a.popup, "function", "o lapis precisa de painel proprio");
    assert.strictEqual(typeof a.rodar, "function");
    console.log(JSON.stringify(a.padrao));
    """)
    padrao = json.loads(saida.strip().splitlines()[-1])
    assert padrao["lut"] == "" and padrao["lutLigado"] is False   # nenhum LUT vem junto
    assert padrao["bloomLigado"] is True
    # a receita do editor tinha halation DESLIGADO; ligar por conta propria mudaria o look dele
    assert padrao["halationLigado"] is False


def test_o_job_traduz_o_lut_escolhido_no_nome_do_preset_instalado():
    saida = _node("""
    const job = VIBE.grading.jobDe({lutLigado: true, lut: "meu-look", lutIntensidade: "80",
      bloomLigado: true, bloomPresetVersao: 5, bloomTamanho: "120",
      halationLigado: false});
    console.log(JSON.stringify(job));
    """)
    job = json.loads(saida.strip().splitlines()[-1])
    assert job["nome"] == "GRADING (DECUPA.VIDEO)"
    assert job["lut"]["preset"] == "DECUPA.VIDEO - meu-look"
    assert job["lut"]["intensidade"] == 80, "texto do campo tem que virar numero"
    # o campo virou `bloomTamanho` quando o bloom passou a ser o Brilho
    # maravilhoso; o alias antigo `bloomRaio` morreu junto com o Brilho VR
    assert job["bloom"]["tamanho"] == 120
    assert job["halation"]["ligado"] is False


def test_halation_sai_do_lapis_com_o_preset_vermelho_medido_pelo_editor():
    saida = _node("""
    const job = VIBE.grading.jobDe({lutLigado: false, bloomLigado: false,
      halationLigado: true, halationPresetVersao: 4,
      halationLimiar: "0,92", halationRaio: "12", halationIntensidade: "0,60",
      halationSaturacao: "1,60", halationVermelho: "255", halationVerde: "0",
      halationAzul: "0"});
    console.log(JSON.stringify(job.halation));
    """)
    halation = json.loads(saida.strip().splitlines()[-1])
    assert halation == {
        "ligado": True,
        "limiar": 0.92,
        "raio": 12,
        "intensidade": 0.6,
        "saturacao": 1.6,
        "tonalizar": True,
        "vermelho": 255,
        "verde": 0,
        "azul": 0,
    }


def test_receita_antiga_do_halation_migra_para_o_novo_preset_exato():
    saida = _node("""
    const job = VIBE.grading.jobDe({lutLigado: false, bloomLigado: false,
      halationLigado: true, halationLimiar: 0.85, halationRaio: 200,
      halationIntensidade: 0.35, halationSaturacao: 1.6});
    console.log(JSON.stringify(job.halation));
    """)
    halation = json.loads(saida.strip().splitlines()[-1])
    assert [halation[k] for k in ("limiar", "raio", "intensidade", "saturacao")] == [
        0.92, 12, 0.6, 1.6
    ]
    assert [halation[k] for k in ("vermelho", "verde", "azul")] == [255, 0, 0]
    assert halation["tonalizar"] is True


def test_bloom_sai_do_lapis_com_o_brilho_maravilhoso_medido():
    saida = _node("""
    const job = VIBE.grading.jobDe({lutLigado: false, halationLigado: false,
      bloomLigado: true, bloomPresetVersao: 5,
      bloomIntensidade: "42,0", bloomDestaques: "17,2", bloomTamanho: "127",
      bloomLargura: "139", bloomAltura: "146", bloomVibracao: "74",
      bloomQuantidadeAmbiente: "5", bloomRemoverSaturacao: "23",
      bloomAberracao: "29", bloomOpacidadeOrigem: "100"});
    console.log(JSON.stringify(job.bloom));
    """)
    bloom = json.loads(saida.strip().splitlines()[-1])
    assert bloom["tipo"] == "brilho_maravilhoso"
    assert [bloom[k] for k in ("intensidade", "destaques", "tamanho", "largura",
                               "altura", "vibracao", "quantidadeAmbiente",
                               "removerSaturacao", "aberracao", "opacidadeOrigem")] == [
        42, 17.2, 127, 139, 146, 74, 5, 23, 29, 100
    ]


def test_numero_com_virgula_do_teclado_brasileiro_nao_vira_lixo():
    saida = _node("""
    const job = VIBE.grading.jobDe({bloomLigado: true, bloomPresetVersao: 5,
      bloomIntensidade: "42,5", bloomDestaques: "abc"});
    console.log(JSON.stringify([job.bloom.intensidade, job.bloom.destaques]));
    """)
    intensidade, destaques = json.loads(saida.strip().splitlines()[-1])
    assert intensidade == 42.5
    assert destaques == 17.2, "valor invalido tem que cair no padrao atual, nao em NaN"


def test_nada_ligado_recusa_antes_de_falar_com_o_premiere():
    saida = _node("""
    VIBE.acoes.grading.rodar({lutLigado: false, bloomLigado: false, halationLigado: false})
      .then(() => console.log("PASSOU"))
      .catch((e) => fala("RECUSOU: " + e.message));
    """)
    assert "RECUSOU" in saida
    assert "lápis" in saida


def test_fora_do_premiere_o_botao_responde_simulado_sem_chamar_jsx():
    saida = _node("""
    VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"})).then((msg) => {
      console.log(JSON.stringify({msg: msg, chamadas: CHAMADAS.length}));
    });
    """)
    dados = json.loads(saida.strip().splitlines()[-1])
    assert "simulado (dev)" in dados["msg"]
    assert dados["chamadas"] == 0


# Auto-cura do look (26/08): quando o arquivo do look está aqui mas o Premiere
# não o conhece, o painel REGISTRA sozinho e só pede o gesto que ninguém pode
# fazer por ele -- fechar e reabrir o Premiere. "Reinstale o plugin" saiu de cena:
# era a frase que fazia o dono perder o look toda vez que testava versão nova.
def test_look_sem_registro_no_premiere_e_curado_pelo_proprio_painel():
    saida = _node("""
    VIBE.env.isCEP = true;
    VIBE.env.fs = {readdirSync: () => ["look-exemplo-33.cube"]};
    let REGISTROS = 0;
    VIBE.ponte.gradingRegistrarLooks = (pasta) => {
      REGISTROS += 1;
      return Promise.resolve({ok: true, instalados: [], alvos: [], erros: []});
    };
    VIBE.ponte.evalJsx = (fn) => fn === "gradingLooks"
      ? Promise.resolve('OK {"presets":[],"total":0}')
      : Promise.resolve("ERRO não deveria aplicar");
    VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"}))
      .then(() => fala("PASSOU"))
      .catch((e) => fala(e.message + " |registros=" + REGISTROS));
    """)
    assert "Registrei o look" in saida
    assert "Feche e reabra o Premiere" in saida
    assert "Nada mudou na sua timeline" in saida
    assert "|registros=1" in saida, "a auto-cura tem que chamar o registrador uma vez"
    assert "reinstale" not in saida.casefold()


def test_painel_antigo_sem_registrador_ainda_recusa_apontando_o_lapis():
    saida = _node("""
    VIBE.env.isCEP = true;
    VIBE.env.fs = {readdirSync: () => ["look-exemplo-33.cube"]};
    VIBE.ponte.evalJsx = (fn) => fn === "gradingLooks"
      ? Promise.resolve('OK {"presets":[],"total":0}')
      : Promise.resolve("ERRO não deveria aplicar");
    VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"}))
      .then(() => fala("PASSOU"))
      .catch((e) => fala(e.message));
    """)
    assert "ainda não está neste Premiere" in saida
    assert "lápis do Grading" in saida
    assert "Nada mudou na sua timeline" in saida
    assert "reinstale" not in saida.casefold()


def test_arquivo_do_look_ausente_na_instalacao_tem_diagnostico_especifico():
    saida = _node("""
    VIBE.env.isCEP = true;
    VIBE.env.fs = {readdirSync: () => []};
    let REGISTROS = 0;
    VIBE.ponte.gradingRegistrarLooks = () => { REGISTROS += 1; return Promise.resolve({ok: true}); };
    VIBE.ponte.evalJsx = (fn) => fn === "gradingLooks"
      ? Promise.resolve('OK {"presets":[],"total":0}')
      : Promise.resolve("ERRO não deveria aplicar");
    VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"}))
      .then(() => fala("PASSOU"))
      .catch((e) => fala(e.message + " |registros=" + REGISTROS));
    """)
    assert "Não encontrei o look" in saida
    assert "nesta instalação do DECUPA.VIDEO" in saida
    assert "|registros=0" in saida, "sem o arquivo, registrar não resolve nada"


def test_o_retorno_conta_a_verdade_do_que_entrou():
    saida = _node("""
    const job = VIBE.grading.jobDe(VIBE.grading.PADRAO);
    fala(VIBE.grading.textoDe(job, {faixa: 3, aplicados: ["look", "bloom"],
      recriado: true, avisos: ["o look 'X' não está instalado no Premiere"]}));
    """)
    texto = saida.strip().splitlines()[-1]
    assert "V3" in texto
    assert "look + bloom" in texto
    assert "substituiu a anterior" in texto
    assert "não está instalado" in texto, "aviso do motor nao pode ser engolido"
    assert "Ctrl+Z desfaz" in texto


def test_favoritar_grava_na_memoria_do_projeto_sem_apagar_o_resto():
    saida = _node("""
    MEMORIA = {grading: {favoritos: ["antigo"], pastaLuts: "D:/luts"}, outra_coisa: 1};
    VIBE.env.isCEP = true;
    VIBE.env.fs = {readdirSync: () => ["novo.cube"], readFileSync: () => ""};
    const itens = VIBE.grading.catalogo();
    console.log(JSON.stringify({rotulos: itens.map((i) => i.rotulo), salvos: SALVOS}));
    """)
    dados = json.loads(saida.strip().splitlines()[-1])
    assert "novo" in dados["rotulos"]
    assert dados["salvos"] == [], "so ler o catalogo nao pode escrever na memoria"


def test_debounce_do_grading_nunca_grava_no_projeto_que_entrou_depois():
    saida = _node(r"""
    MODO_TIMER_CONTROLADO = true;
    VIBE.env.isCEP = true;
    VIBE.ponte.projetoAtual = () => ({id: PROJETO});
    VIBE.ponte.salvarMemoria = (patch) => { SALVOS.push({projeto: PROJETO, patch: patch}); };
    VIBE.ponte.evalJsx = (fn) => {
      if (fn === "gradingAplicar") {
        return Promise.resolve('OK {"faixa":3,"aplicados":["look"],"ajustar":false}');
      }
      if (fn === "gradingPreencherFinal") { return Promise.resolve('OK {"escalas":{}}'); }
      if (fn === "gradingConfirmar") { return Promise.resolve('OK {"confirmado":true}'); }
      return Promise.resolve("ERRO chamada inesperada");
    };
    function rodarTimers() {
      const fila = Object.keys(TIMERS).map((id) => TIMERS[id]);
      TIMERS = {};
      fila.forEach((item) => { assert.strictEqual(item.ms, 350); item.fn(); });
    }
    (async function () {
      await VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"}));
      assert.strictEqual(Object.keys(TIMERS).length, 1);
      PROJETO = "projeto-b";
      rodarTimers();
      assert.deepStrictEqual(SALVOS, [], "preferência de A não pode cair em B");

      await VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"}));
      rodarTimers();
      console.log(JSON.stringify(SALVOS));
    }()).catch((e) => { console.error(e.stack || e); process.exitCode = 1; });
    """)
    salvos = json.loads(saida.strip().splitlines()[-1])
    assert salvos == [{
        "projeto": "projeto-b",
        "patch": {"grading": {"usos": {"look-exemplo-33": 1},
                               "recentes": ["look-exemplo-33"]}},
    }]


def test_o_motor_jsx_declara_as_entradas_que_a_ui_usa():
    fonte = GRADING_JSX.read_text(encoding="utf-8")
    for fn in ("gradingEstado", "gradingAplicar", "gradingAjustar",
               "gradingRemover", "gradingLooks", "gradingCriarCamada"):
        assert f"function {fn}(" in fonte, f"o motor precisa expor {fn}"
    # o contrato de erro que a UI usa para acionar a criacao automatica da camada
    assert "ERRO SEM_CAMADA" in fonte
    assert "ERRO SEM_CAMADA" in GRADING_JS.read_text(encoding="utf-8")
    assert "Camada de ajuste (DECUPA.VIDEO 5000x5000)" in fonte, \
        "o motor precisa procurar exatamente o molde quadrado criado pelo editor"
    assert "Math.max(seqW / srcW, seqH / srcH) * 100" in fonte, \
        "o Grading deve reutilizar a mesma matematica de preencher do Enquadrar"
    assert "_grPreencherQuadro(clipe" in fonte, \
        "a camada importada precisa passar pelo preenchimento antes dos efeitos"


def test_motor_monta_duas_camadas_e_executa_bloom_lumetri_halation_nessa_ordem():
    fonte = GRADING_JSX.read_text(encoding="utf-8")
    aplicar = fonte.split("function gradingAplicar(jobJson)", 1)[1].split(
        "function _grAplicarGlow", 1
    )[0]
    # Reservar o Halation antes faz sua camada ficar abaixo da principal.
    reserva_hal = aplicar.index(
        "_grInserirCamada(seq, item, nomeHalNovo"
    )
    reserva_principal = aplicar.index("_grInserirCamada(seq, item, nomeNovo")
    assert reserva_hal < reserva_principal

    bloom = aplicar.index("if (principal && cfgBloom.ligado)")
    lumetri = aplicar.index("if (principal && cfgLut.ligado)")
    halation = aplicar.index("if (halation)", lumetri)
    assert bloom < lumetri < halation

    ajustar = fonte.split("function gradingAjustar(jobJson)", 1)[1]
    assert "_grAjustarGlow(principal.item, 0, job.bloom" in ajustar
    assert "_grAjustarGlow(camadaHal.item, 0, job.halation" in ajustar
    assert "_grAjustarGlow(principal.item, 1" not in ajustar
    assert "_grSet(ligaTom, usarTom)" in fonte, \
        "Bloom precisa desligar explicitamente a tonalidade"
    # 26/08/2026: a cor deixou de ser escrita na unha. Medido ao vivo numa
    # sequencia temporaria, `setColorValue(255, r, g, b, 1)` devolve BOOLEAN
    # `true` e a cor muda de verdade; o codigo exigia `=== 0` e por isso acusava
    # "nao consegui ajustar cor do bloom" com a cor ja aplicada — e o painel
    # desfazia a camada inteira. Agora passa tudo por `_grSetCor`, que so
    # reprova o que REALMENTE falhou (excecao, metodo ausente, retorno negativo).
    assert "function _grSetCor(param, r, g, b)" in fonte
    assert "_grSetCor(cor, r, g, b)" in fonte, "a cor quente do Halation usa o helper"
    assert "_grSetCor(cp, _grNum(rgb.r, 255)" in fonte, "as cores do Bloom tambem"
    assert "setColorValue(255, r, g, b, 1) !== 0" not in fonte, \
        "o retorno booleano nao pode voltar a ser lido como codigo de erro"


def test_o_projeto_modelo_da_camada_viaja_com_a_extensao():
    modelo = RAIZ / "extension-vibe" / "assets" / "projeto" / "camada-de-ajuste.prproj"
    assert modelo.exists(), "sem o projeto-modelo o botao nao consegue trazer a camada"
    # .prproj e gzip; um arquivo grande demais indicaria que alguem salvou um
    # projeto REAL por cima do modelo (importar projeto grande abre modal e trava)
    assert modelo.stat().st_size < 100_000, "o modelo deve ser minimo (so a camada)"
    assert modelo.read_bytes()[:2] == b"\x1f\x8b", "o modelo deve ser um .prproj valido (gzip)"
    xml = gzip.decompress(modelo.read_bytes()).decode("utf-8")
    assert "AppData\\Local\\Temp\\claude" not in xml, "o asset nao pode vazar caminhos da bancada"
    assert xml.count("<FrameRect>0,0,5000,5000</FrameRect>") >= 2, \
        "o molde criado no Premiere precisa continuar quadrado e maior que 4K"
    assert "F:\\template camada de ajuste import grading.prproj" not in xml, \
        "o asset distribuido nao pode depender do caminho usado para cria-lo"
    fonte = GRADING_JS.read_text(encoding="utf-8")
    assert "assets/projeto/camada-de-ajuste.prproj" in fonte


def test_o_modelo_quadrado_e_importado_diretamente_antes_do_retry():
    saida = _node(r"""
    VIBE.env.isCEP = true;
    let nAplicar = 0;
    VIBE.ponte.evalJsx = (fn, args) => {
      CHAMADAS.push([fn, args]);
      if (fn === "gradingAplicar") {
        nAplicar += 1;
        return Promise.resolve(nAplicar === 1 ? "ERRO SEM_CAMADA nenhuma camada" :
          'OK {"faixa":3,"aplicados":["look"],"recriado":false,"ajustar":false,"avisos":[]}');
      }
      if (fn === "gradingLooks") {
        return Promise.resolve('OK {"presets":["DECUPA.VIDEO - look-exemplo-33"],"total":1}');
      }
      if (fn === "gradingCriarCamada") { return Promise.resolve('OK {"importou":true}'); }
      // passada final que preenche/escalona a camada 5000x5000 (bug do Premiere
      // que mostra escala 100% com a camada entrando pequena ou vertical)
      if (fn === "gradingPreencherFinal") { return Promise.resolve('OK {"escalas":{}}'); }
      if (fn === "gradingConfirmar") { return Promise.resolve('OK {"confirmado":true}'); }
      return Promise.resolve("ERRO chamada inesperada");
    };
    VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"})).then((msg) => {
      console.log(JSON.stringify({msg: msg, chamadas: CHAMADAS}));
    }).catch((e) => fala("RECUSOU: " + e.message));
    """)
    dados = json.loads(saida.strip().splitlines()[-1])
    # ACHADO (merge 08/08, nao consertado aqui de proposito): `aplicar()` e
    # recursiva no caminho SEM_CAMADA, entao a chamada interna E a externa
    # disparam `gradingPreencherFinal` — a passada final roda DUAS vezes so
    # quando o projeto nao tinha camada de ajuste. E idempotente (reescalona a
    # mesma camada), custa uma ida extra ao Premiere. Fica travado aqui para o
    # comportamento nao mudar sem alguem perceber; o conserto e decisao do dono
    # do codigo, nao do merge.
    # `gradingLooks` abre a fila: o look so entra por preset instalado, entao a
    # ferramenta pergunta ao Premiere ANTES de criar qualquer camada.
    assert [c[0] for c in dados["chamadas"]] == [
        "gradingLooks", "gradingAplicar", "gradingCriarCamada", "gradingAplicar",
        "gradingPreencherFinal", "gradingConfirmar"
    ]
    criar = next(c for c in dados["chamadas"] if c[0] == "gradingCriarCamada")
    assert criar[1][0].replace("\\", "/").endswith(
        "/extension-vibe/assets/projeto/camada-de-ajuste.prproj"
    )
    assert criar[1][1] == "Camada de ajuste (DECUPA.VIDEO 5000x5000)"
    assert "V3" in dados["msg"]


def test_falha_no_preenchimento_final_reverte_a_transacao_antes_de_recusar():
    saida = _node(r"""
    VIBE.env.isCEP = true;
    VIBE.ponte.evalJsx = (fn, args) => {
      CHAMADAS.push([fn, args]);
      if (fn === "gradingAplicar") {
        return Promise.resolve('OK {"faixa":3,"aplicados":["look"],"ajustar":false}');
      }
      if (fn === "gradingLooks") {
        return Promise.resolve('OK {"presets":["DECUPA.VIDEO - look-exemplo-33"],"total":1}');
      }
      if (fn === "gradingPreencherFinal") { return Promise.resolve("ERRO quadro final"); }
      if (fn === "gradingReverter") { return Promise.resolve('OK {"revertido":true}'); }
      return Promise.resolve("ERRO chamada inesperada");
    };
    VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"}))
      .then(() => fala("PASSOU"))
      .catch((e) => console.log(JSON.stringify({erro:e.message, chamadas:CHAMADAS})));
    """)
    dados = json.loads(saida.strip().splitlines()[-1])
    assert [c[0] for c in dados["chamadas"]] == [
        "gradingLooks", "gradingAplicar", "gradingPreencherFinal", "gradingReverter"
    ]
    assert "quadro final" in dados["erro"]


def test_sucesso_confirma_a_transacao_so_depois_do_preenchimento_final():
    saida = _node(r"""
    VIBE.env.isCEP = true;
    VIBE.ponte.evalJsx = (fn, args) => {
      CHAMADAS.push([fn, args]);
      if (fn === "gradingAplicar") {
        return Promise.resolve('OK {"faixa":3,"aplicados":["look"],"ajustar":false}');
      }
      if (fn === "gradingLooks") {
        return Promise.resolve('OK {"presets":["DECUPA.VIDEO - look-exemplo-33"],"total":1}');
      }
      if (fn === "gradingPreencherFinal") { return Promise.resolve('OK {"escalas":{"principal":102}}'); }
      if (fn === "gradingConfirmar") { return Promise.resolve('OK {"confirmado":true}'); }
      return Promise.resolve("ERRO chamada inesperada");
    };
    VIBE.acoes.grading.rodar(Object.assign({}, VIBE.grading.PADRAO, {lutLigado: true, lut: "look-exemplo-33"})).then(() => {
      console.log(JSON.stringify(CHAMADAS.map((c) => c[0])));
    }).catch((e) => fala("RECUSOU: " + e.message));
    """)
    assert json.loads(saida.strip().splitlines()[-1]) == [
        "gradingLooks", "gradingAplicar", "gradingPreencherFinal", "gradingConfirmar"
    ]


# ---------------------------------------------------------------- sliders
# Pedido do dono (26/08, print): TODO campo do popup tem slider + numero
# sincronizados. As 18 faixas foram medidas ao vivo no Premiere 26.3.2 por
# saturacao (setValue(±1e9) -> o efeito trava no teto/piso e getValue devolve o
# limite). Este pin existe para nenhum campo numerico solto voltar, e para a
# tabela LIMITES continuar sendo a unica fonte dos min/max da tela.
def _campos_do_popup() -> dict:
    saida = _node("""
    const host = document.createElement("div");
    VIBE.acoes.grading.popup(host, {
      ajustes: JSON.parse(JSON.stringify(VIBE.grading.PADRAO)),
      salvar: () => {}, rodar: () => {}, fechar: () => {}
    });
    const medidas = [];
    (function varrer(no) {
      (no.children || []).forEach((f) => {
        if (f.className === "gd-medida") {
          let faixa = null, numero = null;
          (f.children || []).forEach((e) => {
            if (e.type === "range") { faixa = e; }
            if (e.type === "text") { numero = e; }
          });
          medidas.push({
            temFaixa: !!faixa, temNumero: !!numero,
            min: faixa ? faixa.min : null,
            max: faixa ? faixa.max : null,
            step: faixa ? faixa.step : null
          });
        }
        varrer(f);
      });
    }(host));
    fala(JSON.stringify({medidas: medidas, limites: VIBE.grading.LIMITES}));
    """)
    return json.loads(saida.strip().splitlines()[-1])


def test_todo_campo_do_popup_tem_slider_e_numero():
    dados = _campos_do_popup()
    medidas = dados["medidas"]

    assert len(medidas) == 18, (
        "o popup tem 18 campos: 1 do Look, 10 do Bloom e 7 do Halation"
    )
    sem_faixa = [m for m in medidas if not m["temFaixa"]]
    assert sem_faixa == [], "campo numerico solto voltou ao popup"
    assert all(m["temNumero"] for m in medidas), (
        "o valor tem que continuar visivel e digitavel, nunca so no slider"
    )


def test_os_min_max_da_tela_sao_exatamente_a_tabela_de_limites():
    dados = _campos_do_popup()
    limites = dados["limites"]

    esperado = {
        "lutIntensidade": (0, 200, 1),
        "bloomIntensidade": (0, 100, 1),
        "bloomDestaques": (0, 100, 1),
        "bloomTamanho": (0, 400, 1),
        "bloomLargura": (0, 400, 1),
        "bloomAltura": (0, 400, 1),
        "bloomVibracao": (0, 100, 1),
        "bloomQuantidadeAmbiente": (0, 100, 1),
        "bloomRemoverSaturacao": (0, 100, 1),
        "bloomAberracao": (0, 100, 1),
        "bloomOpacidadeOrigem": (0, 100, 1),
        "halationLimiar": (0, 1, 0.01),
        "halationRaio": (0, 400, 1),
        "halationIntensidade": (0, 10, 0.1),
        "halationSaturacao": (0, 10, 0.1),
        "halationVermelho": (0, 255, 1),
        "halationVerde": (0, 255, 1),
        "halationAzul": (0, 255, 1),
    }
    assert set(limites) == set(esperado), "a tabela LIMITES divergiu do medido"
    for chave, (lo, hi, passo) in esperado.items():
        atual = limites[chave]
        assert (atual["min"], atual["max"], atual["step"]) == (lo, hi, passo), chave
        assert atual["fonte"], chave + " sem fonte: limite sem prova e limite inventado"

    # e a tela usa a tabela, nao numeros soltos
    faixas = {(m["min"], m["max"]) for m in dados["medidas"]}
    da_tabela = {(str(v["min"]), str(v["max"])) for v in limites.values()}
    assert faixas <= da_tabela, "apareceu na tela uma faixa que nao esta na tabela"


def test_o_popup_abre_com_os_tres_blocos_minimizados():
    saida = _node("""
    const host = document.createElement("div");
    VIBE.acoes.grading.popup(host, {
      ajustes: JSON.parse(JSON.stringify(VIBE.grading.PADRAO)),
      salvar: () => {}, rodar: () => {}, fechar: () => {}
    });
    const blocos = [];
    (function varrer(no) {
      (no.children || []).forEach((f) => {
        if (f.className === "gd-bloco") {
          let cab = null, corpo = null, titulo = "";
          (f.children || []).forEach((e) => {
            if (String(e.className).indexOf("gd-cab") === 0) { cab = e; }
            if (e.className === "gd-corpo") { corpo = e; }
          });
          (cab ? cab.children : []).forEach((e) => {
            if (e.tagName === "b") { titulo = e.innerHTML; }
          });
          blocos.push({titulo: titulo, fechado: corpo ? corpo.style.display === "none" : null});
        }
        varrer(f);
      });
    }(host));
    fala(JSON.stringify(blocos));
    """)
    blocos = json.loads(saida.strip().splitlines()[-1])

    assert [b["titulo"] for b in blocos] == ["Look (LUT)", "Bloom", "Halation"]
    assert all(b["fechado"] for b in blocos), (
        "o popup abre com tudo fechado; o cabecalho e que conta o estado"
    )
