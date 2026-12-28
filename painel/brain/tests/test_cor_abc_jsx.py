from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]


def _read(name):
    return (ROOT / "jsx" / name).read_text(encoding="utf-8")


def test_scripts_exist_and_remain_extendscript_es3():
    for name in ("cor_abc_coletar.jsx", "cor_abc_aplicar.jsx", "cor_abc_diagnostico.jsx"):
        text = _read(name)
        assert "=>" not in text
        assert "let " not in text
        assert "const " not in text
        assert "JSON.stringify" in text


def test_collector_filters_non_media_and_records_original_state():
    text = _read("cor_abc_coletar.jsx")
    assert "getMediaPath" in text
    assert "projectItem" in text
    assert "componentes" in text
    assert "ajuste" in text.lower()
    assert "sequenceID" in text


def test_applier_has_three_named_copies_and_protects_source_sequence():
    text = _read("cor_abc_aplicar.jsx")
    for name in ("COR ABC - A TECNICO", "COR ABC - B APRENDIDO", "COR ABC - C HIBRIDO"):
        assert name in text
    assert "sequencia_original_protegida" in text
    assert "clone" in text.lower()
    assert "AE.ADBE Lumetri" in text
    assert "remove(true)" not in text
    assert "COR_ABC_PREFIX" in text


def test_applier_and_diagnostic_accept_v2_comparison_labels():
    for script in ("cor_abc_aplicar.jsx", "cor_abc_diagnostico.jsx"):
        text = _read(script)
        assert "COR_ABC_ROTULOS" in text
        for label in ("A CONSERVADOR", "B TONAL", "C ADAPTATIVO"):
            assert label in text


def test_applier_filters_adjustment_layers_and_is_idempotent():
    text = _read("cor_abc_aplicar.jsx")
    assert "isAdjustmentLayer" in text
    assert "COR_ABC" in text
    assert "encontrarLumetriCorABC" in text
    assert "setValue" in text
    assert "qeClip(seq,t,cl)" in text
    assert "qeClip(seq,t,c)" not in text


def test_diagnostic_verifies_original_and_reads_applied_values():
    text = _read("cor_abc_diagnostico.jsx")
    assert "originalIntacta" in text
    assert "getValue" in text
    assert "ajusteTocado" in text
    assert "COR ABC - A TECNICO" in text
    assert "COR_ABC_PREFIX" in text
    for controle in ("temperatura", "tonalidade", "saturacao", "exposicao", "contraste",
                     "realces", "sombras", "brancos", "pretos"):
        assert controle + ":Number(" in text


def test_batch_creator_is_additive_and_restores_project_item_trims():
    text = _read("cor_abc_criar_lote.jsx")
    assert "createNewSequenceFromClips" in text
    assert "COR ABC TESTES" in text
    assert "sequencia_ja_existe" in text
    assert "getInPoint" in text and "getOutPoint" in text
    assert "setInPoint(orig[r].pin" in text
    assert "setOutPoint(orig[r].pout" in text
