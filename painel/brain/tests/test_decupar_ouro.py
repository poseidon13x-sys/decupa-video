"""Selecao disjunta do ouro (Estagio 3B): gates eliminatorios (foco/estatico) e
cap de diversidade por arquivo/cena-burra, alem do cap de grupo semantico."""
import json

from brain.decupar_ouro import carregar_modelo, selecionar


def _c(src, tin, tout, score, **extra):
    d = {"src": src, "in": tin, "out": tout, "score": score}
    d.update(extra)
    return d


# ---------------- carregar_modelo: prefere v2, cai no v1 (Onda 1.3) ----------------
def test_carregar_modelo_prefere_v2(tmp_path):
    (tmp_path / "e8_modelo.json").write_text(json.dumps({"feats": ["a"], "tag": "v1"}))
    (tmp_path / "e8_modelo_v2.json").write_text(json.dumps({"feats": ["a", "b"], "tag": "v2"}))
    assert carregar_modelo(str(tmp_path))["tag"] == "v2"


def test_carregar_modelo_fallback_v1(tmp_path):
    (tmp_path / "e8_modelo.json").write_text(json.dumps({"feats": ["a"], "tag": "v1"}))
    assert carregar_modelo(str(tmp_path))["tag"] == "v1"


# ---------------- gates eliminatorios ----------------
def test_gate_blur_veta_do_ouro_e_da_duvida():
    cand = [
        _c("A", 0.0, 3.0, 9.0, blur_p10=40.0),     # borrado: veto
        _c("B", 0.0, 3.0, 8.0, blur_p10=500.0),    # nitido: passa
    ]
    out = selecionar(cand, {}, 60.0, 60.0, blur_min=150.0)
    pilhas = {c["src"]: c["pilha"] for c in out}
    assert "A" not in pilhas          # vetado -> sem pilha (vira lixo no complemento)
    assert pilhas.get("B") == "ouro"


def test_gate_estatico_veta():
    cand = [
        _c("A", 0.0, 3.0, 9.0, blur_p10=500.0, fracao_estatica=0.7),   # parado: veto
        _c("B", 0.0, 3.0, 8.0, blur_p10=500.0, fracao_estatica=0.0),
    ]
    out = selecionar(cand, {}, 60.0, 60.0)
    pilhas = {c["src"]: c["pilha"] for c in out}
    assert "A" not in pilhas
    assert pilhas.get("B") == "ouro"


def test_gate_foco_cacando_veta():
    # Onda 2.3: a visao v2 marcou a lente CACANDO foco -> veto semantico, soma ao
    # gate numerico de blur (pega o foco pulsando que o blur medio nao ve)
    cand = [
        _c("A", 0.0, 3.0, 9.0, foco="cacando"),
        _c("B", 0.0, 3.0, 8.0, foco="nitido"),
        _c("C", 0.0, 3.0, 7.0),                    # sem visao: permissivo
    ]
    out = selecionar(cand, {}, 60.0, 60.0)
    pilhas = {c["src"]: c["pilha"] for c in out}
    assert "A" not in pilhas
    assert pilhas.get("B") == "ouro" and pilhas.get("C") == "ouro"


def test_gate_ausente_nao_veta():
    # candidato sem os campos de gate (cache antigo) -> permissivo, entra normal
    cand = [_c("A", 0.0, 3.0, 9.0)]
    out = selecionar(cand, {}, 60.0, 60.0)
    assert out and out[0]["pilha"] == "ouro"


# ---------------- cap por arquivo ----------------
def test_cap_por_arquivo_limita_ouro_do_mesmo_src():
    # 5 takes disjuntos e distantes (>8s) do MESMO arquivo, todos nota alta.
    cand = [_c("A", i * 10.0, i * 10.0 + 3.0, 9.0 - i * 0.1) for i in range(5)]
    out = selecionar(cand, {}, 600.0, 600.0, cap_arquivo=3)
    ouro = [c for c in out if c["pilha"] == "ouro"]
    assert len(ouro) == 3          # cap por arquivo trava em 3
    # os 2 perdedores por cap nao somem: seguem no rascunho (duvida/variacao)
    assert len(out) == 5


def test_cap_arquivo_perdedor_vira_variacao_quando_corte_cai():
    # arquivo A tem 4 takes fortes; B e C enchem o ouro com notas menores, o que
    # DERRUBA o corte_ouro abaixo do 4o take de A -> ele vira variacao (nota de
    # ouro, perdeu pro cap de arquivo), nao duvida.
    cand = [_c("A", i * 10.0, i * 10.0 + 3.0, 9.0) for i in range(4)]
    cand += [_c("B", 0.0, 3.0, 2.0), _c("C", 0.0, 3.0, 1.5)]
    out = selecionar(cand, {}, 600.0, 600.0, cap_arquivo=3)
    ouroA = [c for c in out if c["src"] == "A" and c["pilha"] == "ouro"]
    varA = [c for c in out if c["src"] == "A" and c["pilha"] == "variacao"]
    assert len(ouroA) == 3
    assert len(varA) == 1


# ---------------- cena burra (janelas proximas no mesmo arquivo) ----------------
def test_cap_cena_burra_limita_janelas_proximas():
    # 4 takes do mesmo arquivo, TODOS com centro dentro de 8s (mesma cena burra).
    cand = [_c("A", 0.0, 2.0, 9.0), _c("A", 2.0, 4.0, 8.9),
            _c("A", 4.0, 6.0, 8.8), _c("A", 6.0, 8.0, 8.7)]
    out = selecionar(cand, {}, 600.0, 600.0, cap_arquivo=3, cap_cena=2)
    ouro = [c for c in out if c["pilha"] == "ouro"]
    assert len(ouro) == 2          # cluster local trava em 2 antes do cap de arquivo


def test_cena_distante_no_mesmo_arquivo_nao_conta_como_cluster():
    # 2 takes MUITO distantes (>8s) = cenas diferentes -> ambos entram
    cand = [_c("A", 0.0, 2.0, 9.0), _c("A", 30.0, 32.0, 8.9)]
    out = selecionar(cand, {}, 600.0, 600.0, cap_arquivo=3, cap_cena=2)
    ouro = [c for c in out if c["pilha"] == "ouro"]
    assert len(ouro) == 2


# ---------------- compat: caps nao quebram o cap de grupo semantico ----------------
def test_cap_grupo_semantico_continua_valendo():
    # dois arquivos diferentes, MESMO grupo semantico -> cap_grupo=2 nao trava (sao 2)
    cand = [_c("A", 0.0, 3.0, 9.0), _c("B", 0.0, 3.0, 8.5)]
    grupos = {("A", 0.0): 1, ("B", 0.0): 1}
    out = selecionar(cand, {}, 600.0, 600.0, grupos=grupos, cap_grupo=2)
    ouro = [c for c in out if c["pilha"] == "ouro"]
    assert len(ouro) == 2
