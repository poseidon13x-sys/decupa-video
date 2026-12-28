from brain.decupar_of import processar


def test_processa_manifest_e_gera_results(clip_pan, clip_static):
    manifest = {
        "versao": 1, "preset": "musical", "variante_evento": None, "gate_blur": True,
        "clipes": [
            {"id": 0, "nome": "pan.mp4", "original": clip_pan, "proxy": None,
             "fps": 24, "in_origem": 0.0, "out_origem": 99},
            {"id": 1, "nome": "static.mp4", "original": clip_static, "proxy": None,
             "fps": 24, "in_origem": 0.0, "out_origem": 99},
        ],
    }
    res = processar(manifest)
    assert res["resumo"]["arquivos"] == 2
    assert set(res["resumo"]["sem_proxy"]) == {"pan.mp4", "static.mp4"}
    bons_pan = [s for s in res["segmentos"] if s["clipe_id"] == 0 and s["veredito"] == "bom"]
    bons_static = [s for s in res["segmentos"] if s["clipe_id"] == 1 and s["veredito"] == "bom"]
    assert len(bons_pan) >= 1
    assert len(bons_static) == 0
