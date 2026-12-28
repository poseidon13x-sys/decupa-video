"""Contrato da reorg da montagem — dropdown de 2 eixos (spec 2026-07-19).

Cobre o mapeamento da nova UI pro backend que já existe (rodarDiretor):
regras -> clássico; assinatura -> criativo + receita; Espinha -> modo
institucional; Espinha × assinatura -> institucional criativo. O painel deve
enviar os dois eixos juntos e o backend deve executar a rota combinada.
"""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_mapeamento_puro_do_dropdown_fala_e_combo_no_javascript_real():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const project = process.argv[2].replace(/\\/g, "/");
const VIBE = {
  estacoes: {}, views: {}, config: {PROJECT: project},
  ui: {}, icons: {}, estado: {}, fila: {}, proxyVigia: {}, briefing: {},
  env: {}, ponte: {CANCELADO: {}}
};
const context = {
  window: {VIBE}, document: {}, console, Promise, JSON, Object, Array, Number,
  String, Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat,
  setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
  clearInterval: () => {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: process.argv[1]});
const m = context.window.VIBE.montagemUI;
assert.ok(m, "VIBE.montagemUI exposto");

// eixo 2 (Como cortar): o antigo "Institucional" saiu do dropdown (virou Espinha)
assert.strictEqual(m.cerebroReceitaValida("institucional"), "nicho");
assert.strictEqual(m.cerebroReceitaValida("formatura"), "formatura");
assert.strictEqual(m.cerebroReceitaValida("qualquer-coisa"), "nicho");

// rótulo do selo: Por regras (clássico) × minha assinatura
assert.strictEqual(m.cerebroRotulo({criativo:{ligado:false}}), "Por regras");
assert.strictEqual(m.cerebroRotulo({criativo:{ligado:true, receita:"formatura"}}), "Formatura");

// eixo 1 (papel da fala): a UI só reescreve d.modo + d.fala.ligado
let d = {fala:{ligado:false}, criativo:{ligado:true, receita:"formatura"}, modo:"batida"};
m.aplicarFalaPapel(d, "espinha");
assert.strictEqual(d.falaPapel, "espinha");
assert.strictEqual(d.modo, "institucional");   // Espinha = institucional de hoje (clássico + fala)
assert.strictEqual(d.fala.ligado, true);
m.aplicarFalaPapel(d, "camada");
assert.strictEqual(d.falaPapel, "camada");
assert.strictEqual(d.modo, "batida");           // Camada conduz pela batida, fala por cima
assert.strictEqual(d.fala.ligado, true);
m.aplicarFalaPapel(d, "off");
assert.strictEqual(d.falaPapel, "off");
assert.strictEqual(d.modo, "batida");
assert.strictEqual(d.fala.ligado, false);
m.aplicarFalaPapel(d, "coisa-invalida");        // saneia pra off
assert.strictEqual(d.falaPapel, "off");

// não existe mais uma regra de bloqueio para Espinha × assinatura
assert.strictEqual(typeof m.comboBloqueado, "undefined");

// nome da timeline referencia os eventos, mas respeita um nome dado pelo editor
assert.strictEqual(m.rotuloMontagemEventos(["FEIRA"], ""), "FEIRA");
assert.strictEqual(m.rotuloMontagemEventos(["FEIRA","PRE INTERNATO"], ""),
  "FEIRA + PRE INTERNATO");
assert.strictEqual(m.rotuloMontagemEventos(["FEIRA","PRE INTERNATO"], "Filme da turma"),
  "Filme da turma");
"""
    subprocess.run(
        ["node", "-e", harness, str(FLUXO), str(ROOT)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )


def test_wiring_do_dropdown_abas_selo_e_montar_unico():
    js = FLUXO.read_text(encoding="utf-8")
    # dropdown "Como cortar?" agrupado (assinaturas / referência / Por regras)
    assert 'campoMontar("Como cortar?"' in js
    assert '["festa_eletronica", "formatura", "emocional"]' in js
    assert '["nicho"]' in js
    assert '["regras"]' in js
    # regras -> clássico; assinatura -> criativo + receita
    assert 'if (dropCerebro.value === "regras") { d.criativo.ligado = false; }' in js
    assert 'd.criativo.ligado = true; d.criativo.receita = dropCerebro.value;' in js
    # abas de categoria Cortar/Fala/Efeitos/Grade
    assert '["cortar", "Cortar"], ["fala", "Fala"], ["efeitos", "Efeitos"], ["grade", "Grade"]' in js
    # aba Fala: 3 estados + persistência do papel
    assert '{ t: "Desligada", v: "off" }, { t: "Camada", v: "camada" }, { t: "Espinha", v: "espinha" }' in js
    assert 'aplicarFalaPapel(d, v); persistirFalaPapel(d);' in js
    assert 'est.dados().diretorFalaPapel' in js
    assert 'diretorFalaPapel: d.falaPapel' in js
    # Espinha + assinatura fica pronta e segue os dois eixos até o backend
    assert 'var bloqueado = d.falaPapel === "espinha" && d.criativo.ligado;' not in js
    assert 'btnMontar.disabled = bloqueado;' not in js
    assert 'ui.botao("Criar ideia irmã"' in js
    assert "btnOutra" not in js
    assert "Em breve" not in js
    # WP1 (26/08): UM gerador de argv (diretor-args.js) pra Manual e Fila
    assert 'var args = VIBE.diretorSnapshot.args(snapshotDiretor, pedido);' in js
    assert 'receitaCaminho: usarCriativo ? caminhoReceitaCriativa(d.criativo.receita) : ""' in js
    args_js = (ROOT / "extension-vibe" / "js" / "v4" / "diretor-args.js").read_text(encoding="utf-8")
    snapshot_js = (ROOT / "extension-vibe" / "js" / "v4" / "diretor-snapshot.js").read_text(encoding="utf-8")
    assert 'VIBE.diretorArgs.montar(pedido)' in snapshot_js
    assert '"--motor-criativo", usarCriativo ? "1" : "0"' in args_js
    assert '"--receita-criativa", usarCriativo ? str(criativo.receitaCaminho) : ""' in args_js
    # UM botão Montar (os dois duplicados e o toggle escondido morreram);
    # a capacidade "juntar em sequência" foi preservada
    assert '"Montar na batida (recomendado)"' not in js
    assert '"Montar rascunho"' not in js
    assert 'ui.toggle("Usar o Diretor Criativo' not in js
    assert "Juntar takes em sequência — sem usar a batida" in js
    # a assinatura de rodarDiretor não muda (o motor é o mesmo)
    assert "async function rodarDiretor(d, selCam, runner, prog, irma)" in js


def test_a_edicao_de_fala_permanece_minimizavel_nao_vira_modal():
    js = FLUXO.read_text(encoding="utf-8")
    # renderFalaDiretor (edição de palavras/roteiro) segue embutida na aba Fala
    assert "if (d.falaPapel !== \"off\") { wrap.appendChild(renderFalaDiretor(d)); }" in js
    # e continua sendo a mesma função minimizável (acordeões internos), não um modal novo
    assert "function renderFalaDiretor(d)" in js


def test_backend_executa_espinha_com_assinatura_no_motor_institucional_criativo(
        tmp_path, monkeypatch):
    """A combinação liberada não pode recuar silenciosamente para a batida."""
    from brain.editar import diretor as diretor
    from brain.editar import diretor_criativo_institucional as institucional

    receita = {"perfil": {"alvo_expor_fala": 0.4}}
    contexto = {
        "modo": "institucional",
        "fala_existente": None,
        "receita_criativa": receita,
        "ousadia_criativa": 0.65,
        "seq": {"fps": 25.0, "w": 1920, "h": 1080},
        "camadas": [], "pool": [], "perfil": {}, "orientacoes": {},
        "pasta": str(tmp_path),
    }
    prova = {}

    def executar_institucional(ctx, receita_recebida, *, seed, ousadia):
        prova.update({
            "modo": ctx["modo"], "receita": receita_recebida,
            "seed": seed, "ousadia": ousadia,
        })
        return {
            "motor": "diretor_criativo", "fallback": False,
            "clips": [], "eventos_ritmo": [], "partitura": {"eventos": []},
            "meta": {"institucional": True},
        }

    def gravar_saida(resultado, ctx, letra, cfg, **kwargs):
        prova["resultado"] = resultado
        return {"opcao": letra, "motor": resultado["motor"]}

    monkeypatch.setattr(institucional, "executar_institucional", executar_institucional)
    monkeypatch.setattr(diretor.DC, "executar", lambda *a, **k: (_ for _ in ()).throw(
        AssertionError("Espinha não pode entrar na rota criativa de batida")))
    monkeypatch.setattr(diretor.DC, "gravar_saida_atual", gravar_saida)
    monkeypatch.setattr(diretor, "completar_cobertura_segura", lambda clips, *a, **k: {
        "clips": clips, "adicionados": 0,
    })
    monkeypatch.setattr(diretor, "validar_cobertura_total", lambda *a, **k: None)
    monkeypatch.setattr(diretor, "enquadrar_clips", lambda *a, **k: None)

    resumo = diretor._rodar_opcao_criativo("A", {
        "estilo": "padrao", "seed": 101, "rotulo": "assinatura",
    }, contexto)

    assert resumo == {"opcao": "A", "motor": "diretor_criativo"}
    assert prova["modo"] == "institucional"
    assert prova["receita"] is receita
    assert prova["seed"] == 101
    assert prova["ousadia"] == 0.65
    assert prova["resultado"]["meta"]["institucional"] is True


def test_motor_institucional_criativo_real_monta_fala_e_broll():
    """Smoke determinístico do módulo real usado por Espinha + assinatura."""
    import json

    from brain.editar import diretor_criativo_institucional as institucional

    receita = json.loads((
        ROOT / "brain" / "diretor_criativo" / "receitas" / "styledna_nicho.json"
    ).read_text(encoding="utf-8"))
    pool = [{
        "src": "take-%02d" % indice,
        "orig": "F:/TAKE-%02d.MOV" % indice,
        "in": 0.0, "out": 6.0, "score": float(30 - indice),
        "fps_origem": 60, "mag_media": 0.6,
    } for indice in range(30)]
    contexto = {
        "modo": "institucional",
        "seq": {"fps": 30.0, "w": 1920, "h": 1080},
        "camadas": [{
            "id": "musica-1", "bpm": 120.0, "primeiraBatida": 0.0,
            "duracaoModo": "digitada", "duracaoValor": 8.0,
            "musica": {
                "bpm": 120.0, "fase_s": 0.0, "dur_s": 8.0,
                "offset_timeline": 0.0, "fim_timeline": 8.0,
                "drops": [4.0], "drop_s": 4.0,
                "secoes": {"pre_drop": [0.0, 4.0], "drop": [4.0, 7.0],
                            "fade": [7.0, 8.0]},
                "fills": [],
            },
        }],
        "pool": pool,
        "falapool": [{
            "src": "fala-1", "orig": "F:/FALA.MOV",
            "in": 0.0, "out": 2.0,
        }],
        "vads_fala": {}, "perfil": {"alvo_expor_fala": 0.4},
        "resolucoes": {item["orig"]: [1920, 1080] for item in pool},
    }

    resultado = institucional.executar_institucional(
        contexto, receita, seed=101, ousadia=0.65)

    assert resultado["motor"] == "diretor_criativo"
    assert resultado["fallback"] is False
    assert resultado["partitura"]["meta"]["institucional"] is True
    assert any(clip["audio"] == "fala" and clip["orig"] == "F:/FALA.MOV"
               for clip in resultado["clips"])
    assert any(clip["audio"] == "nenhum" and clip["orig"] != "F:/FALA.MOV"
               for clip in resultado["clips"])
