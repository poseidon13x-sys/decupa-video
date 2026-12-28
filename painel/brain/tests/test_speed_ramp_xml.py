import math
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from brain.diretor_criativo import gramatica
from brain.diretor_criativo.gramatica import Take
from brain.editar import diretor_criativo_adapter as adapter
from brain.editar.speed_ramp_xml import (
    RampProfile,
    RampSettings,
    _cap_profile,
    build_rhythm_temp_xml,
    build_temp_xml,
    graph_points,
    normalize_settings,
    run,
)


def _source_xml():
    return ET.fromstring(
        """<xmeml version="5"><sequence id="main"><name>EDIT</name><duration>500</duration>
        <rate><timebase>24</timebase><ntsc>FALSE</ntsc></rate><media><video>
        <format><samplecharacteristics><rate><timebase>24</timebase><ntsc>FALSE</ntsc></rate>
        <width>1920</width><height>1080</height></samplecharacteristics></format>
        <track/><track><clipitem id="c1"><name>BROLL.MOV</name><duration>300</duration>
        <rate><timebase>24</timebase><ntsc>FALSE</ntsc></rate><start>240</start><end>300</end>
        <in>24</in><out>84</out><file id="f1"><name>BROLL.MOV</name>
        <pathurl>file://localhost/F:/BROLL.MOV</pathurl><rate><timebase>24</timebase><ntsc>FALSE</ntsc></rate>
        <duration>300</duration><media><video/></media></file>
        <filter><effect><effectid>basic</effectid></effect></filter><link><linkclipref>a1</linkclipref></link>
        </clipitem></track></video><audio><track><clipitem id="a1"/></track></audio></media></sequence></xmeml>"""
    )


def test_presets_e_pontas():
    suave = normalize_settings({"preset": "suave", "ponta": "saida"})
    assert suave.pico_pct == 400
    assert suave.plato_f == 2
    assert not suave.entrada and suave.saida
    assinatura = normalize_settings({"preset": "assinatura", "ponta": "ambas"})
    assert assinatura.pico_pct == 1200
    assert assinatura.entrada and assinatura.saida


def test_graph_entrada_linear_assinatura():
    points = graph_points(24, 84, RampSettings(1200, 3, 7, True, False))
    assert [(p["when"], p["kind"]) for p in points] == [
        (24, "virtual_in"),
        (27, "ramp_start"),
        (34, "ramp_end"),
        (84, "virtual_out"),
    ]
    assert points[1]["value"] - points[0]["value"] == 36
    assert points[2]["value"] - points[1]["value"] in (45, 46)


def test_graph_saida_e_ambas_respeitam_fim():
    saida = graph_points(10, 70, RampSettings(400, 2, 9, False, True))
    assert [p["kind"] for p in saida] == ["virtual_in", "ramp_start", "ramp_end", "virtual_out"]
    ambas = graph_points(0, 60, RampSettings(400, 2, 9, True, True))
    assert [p["kind"] for p in ambas].count("ramp_start") == 2
    assert [p["kind"] for p in ambas].count("ramp_end") == 2


def test_clipe_curto_e_rejeitado():
    with pytest.raises(ValueError, match="curto demais"):
        graph_points(0, 20, RampSettings(1200, 3, 7, True, True))


def test_xml_temporario_e_video_only_sem_nest():
    xml, meta = build_temp_xml(
        _source_xml(),
        {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV", "path": "F:/BROLL.MOV", "temp_name": "VIBE_RAMP_TMP_1"},
        RampSettings(400, 2, 9, True, False),
        24,
    )
    root = ET.fromstring(xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    assert root.find("./sequence/media/audio") is None
    tracks = root.findall("./sequence/media/video/track")
    assert len(tracks) == 2
    assert tracks[0].find("clipitem") is None
    clip = tracks[1].find("clipitem")
    assert clip is not None
    assert clip.find("link") is None
    assert clip.findtext("start") == "0"
    assert clip.findtext("end") == "60"
    assert clip.find("./filter/effect[effectid='basic']") is not None
    assert clip.find("./filter/effect[effectid='timeremap']") is not None
    assert "VIBE_SPEEDRAMP_V1" in clip.findtext("./logginginfo/lognote")
    assert clip.findtext("name").endswith(" [RAMP] {VIBE_RAMP_TMP_1}")
    assert meta["track"] == 1


def test_rampa_manual_e_rejeitada_sem_sobrescrever():
    root = _source_xml()
    clip = root.find("./sequence/media/video/track[2]/clipitem")
    clip.append(ET.fromstring("<filter><effect><effectid>timeremap</effectid><parameter><parameterid>variablespeed</parameterid><value>1</value></parameter></effect></filter>"))
    with pytest.raises(ValueError, match="rampa manual"):
        build_temp_xml(
            root,
            {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV", "path": "F:/BROLL.MOV", "temp_name": "TMP"},
            RampSettings(400, 2, 9, True, False),
            24,
        )


def test_saida_posterior_preserva_entrada_vibe_e_nao_duplica():
    first_xml, _ = build_temp_xml(
        _source_xml(),
        {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV", "path": "F:/BROLL.MOV", "temp_name": "TMP_IN"},
        RampSettings(400, 2, 9, True, False),
        24,
    )
    first_root = ET.fromstring(first_xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    first_keys = first_root.findall(".//parameter[parameterid='graphdict']/keyframe")
    first_entry = [(k.findtext("when"), k.findtext("value")) for k in first_keys
                   if k.findtext("pproRampStart") == "TRUE" or k.findtext("pproRampEnd") == "TRUE"]
    second_xml, meta = build_temp_xml(
        first_root,
        {"track": 1, "start": 0, "end": 2.5, "name": "BROLL.MOV", "path": "F:/BROLL.MOV", "temp_name": "TMP_OUT"},
        RampSettings(1200, 3, 7, False, True),
        24,
    )
    root = ET.fromstring(second_xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    keys = root.findall(".//parameter[parameterid='graphdict']/keyframe")
    assert sum(k.findtext("pproRampStart") == "TRUE" for k in keys) == 2
    assert sum(k.findtext("pproRampEnd") == "TRUE" for k in keys) == 2
    second_entry = [(k.findtext("when"), k.findtext("value")) for k in keys[:3]
                    if k.findtext("pproRampStart") == "TRUE" or k.findtext("pproRampEnd") == "TRUE"]
    assert second_entry == first_entry
    assert meta["preserved_entry"] is True
    assert meta["preserved_exit"] is False


def test_gate_limita_pico_ao_handle_disponivel_mantendo_duracao():
    root = _source_xml()
    root.find(".//file/duration").text = "100"
    xml, meta = build_temp_xml(
        root,
        {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV", "path": "F:/BROLL.MOV", "temp_name": "TMP_CAP"},
        RampSettings(1200, 3, 7, True, False),
        24,
    )
    out = ET.fromstring(xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    clip = out.find("./sequence/media/video/track[2]/clipitem")
    assert clip.findtext("start") == "0"
    assert clip.findtext("end") == "60"
    assert meta["capped"] is True
    assert 340 < meta["actual_peak_pct"] < 350
    values = [int(k.findtext("value")) for k in out.findall(".//parameter[parameterid='graphdict']/keyframe")]
    assert values[-1] <= 100


def test_gate_distingue_midia_desconhecida_de_zero_handle():
    request = RampSettings(400, 2, 9, True, False)
    profile, capped, actual = _cap_profile(RampProfile(), request, 60, None)
    assert profile.entrada.pico_pct == 400
    assert capped is False and actual == 400
    with pytest.raises(ValueError, match="janela editorial|sem midia restante"):
        _cap_profile(RampProfile(), request, 60, 0)


def test_rampa_limita_pelo_minimo_da_janela_editorial_e_midia_fisica():
    target = {
        "track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV",
        "path": "F:/BROLL.MOV", "temp_name": "DIR_CAP_EDITORIAL",
        "source_in": 1.0, "source_out": 1.0 + 70 / 24,
    }
    xml, meta = build_rhythm_temp_xml(
        _source_xml(), target,
        {"id": "ritmo_cap", "tipo": "speed_ramp_linear", "params": {
            "ponta": "in", "interpolacao": "linear", "velocidade_extremo": 4.0,
            "rampa_f": 9, "plato_f": 2,
        }}, 24)
    out = ET.fromstring(xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    values = [int(k.findtext("value")) for k in
              out.findall(".//parameter[parameterid='graphdict']/keyframe")]
    assert meta["source_limit_frames"] == 70
    assert meta["capped"] is True
    assert values[-1] <= 24 + 70


@pytest.mark.parametrize("fps", [24, 30, 60])
def test_fatia_padrao_da_gramatica_cobre_o_perfil_automatico_sem_gap(fps):
    limiares = gramatica.limiares_padrao()
    take = Take(id="ramp", dur_s=10.0, janela_in_s=0.0, peak_frac=0.5)
    mov = gramatica.instanciar("ramp", limiares)
    source_in, source_out = gramatica.fatiar(
        take, dur_timeline_s=2.5, mov=mov, limiares=limiares)
    params = gramatica.evento_ritmo(mov, limiares)

    xml, meta = build_rhythm_temp_xml(
        _source_xml(),
        {"track": 1, "start": 10, "end": 12.5, "timeline_start": 10,
         "timeline_end": 12.5, "name": "BROLL.MOV", "path": "F:/BROLL.MOV",
         "temp_name": f"DIR_RAMP_{fps}", "source_in": source_in,
         "source_out": source_out},
        {"id": f"ritmo_{fps}", "tipo": "speed_ramp_linear", "params": params},
        fps,
    )

    assert xml
    assert meta["duration_frames"] == round(2.5 * fps)
    assert meta["source_limit_frames"] >= meta["duration_frames"]


@pytest.mark.parametrize("fps", [24, 29.97, 60])
def test_slowmo_gramatica_adapter_writer_nao_perde_frame_de_fonte(fps):
    limiares = gramatica.limiares_padrao()
    take = Take(
        id="slow_quantizado", dur_s=2.0, janela_in_s=0.03,
        fps_origem=60, mag_media=1.0, peak_frac=0.0,
        src="F:/BROLL.MOV",
    )
    mov = gramatica.instanciar("slowmo", limiares)
    source_in, source_out = gramatica.fatiar(
        take, dur_timeline_s=1.23, mov=mov, limiares=limiares)
    evento = {
        "take_id": take.id, "t_timeline_s": 10.0,
        "dur_timeline_s": 1.23, "in_s": source_in, "out_s": source_out,
        "movimento": "slowmo", "ritmo": gramatica.evento_ritmo(mov, limiares),
    }
    contrato = adapter.partitura_para_contrato_atual(
        {"eventos": [evento]}, [take], {"primeiraBatida": 0.0},
        track=1, fps=fps)
    ritmo = contrato["eventos_ritmo"][0]
    target = dict(ritmo["alvo"])
    target.update({
        "timeline_start": target["start"], "timeline_end": target["end"],
        "source_in": target["in"], "source_out": target["out"],
        "name": "BROLL.MOV", "path": "F:/BROLL.MOV", "temp_name": "SLOW_E2E",
    })

    xml, meta = build_rhythm_temp_xml(_source_xml(), target, ritmo, fps)

    consumidos = meta["points"][-1]["value"] - meta["points"][0]["value"]
    assert xml
    assert meta["source_limit_frames"] >= consumidos
    source_in_f = int((target["source_in"] * fps) // 1)
    source_out_f = int((target["source_out"] * fps) // 1)
    assert source_out_f - source_in_f >= consumidos
    assert source_in_f >= math.ceil(take.janela_in_s * fps - 1e-7)
    assert source_out_f <= math.floor(take.janela_out_s * fps + 1e-7)


def test_slowmo_perto_do_fim_usa_so_a_janela_curta_e_mantem_slot_final():
    root = _source_xml()
    clip = root.find("./sequence/media/video/track[2]/clipitem")
    clip.find("end").text = "255"       # plantio de 15 frames
    clip.find("in").text = "270"
    clip.find("out").text = "285"
    xml, meta = build_rhythm_temp_xml(
        root,
        {"track": 1, "start": 10, "end": 12.5, "timeline_start": 10,
         "timeline_end": 12.5, "plant_end": 10.625, "name": "BROLL.MOV",
         "path": "F:/BROLL.MOV", "expected_path": "F:/BROLL.MOV",
         "expected_nodeId": "project-item-42", "temp_name": "DIR_SLOW_TAIL",
         "source_in": 270 / 24, "source_out": 300 / 24},
        {"id": "ritmo_slow_tail", "tipo": "slowmo_constante",
         "params": {"velocidade": 0.25}}, 24)
    out = ET.fromstring(xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    temporal = out.find("./sequence/media/video/track[2]/clipitem")
    assert temporal.findtext("end") == "60"
    assert temporal.findtext("out") == "285"
    assert meta["planted_duration_frames"] == 15
    assert meta["duration_frames"] == 60
    assert meta["source_limit_frames"] == 30
    assert meta["expected_end"] == 12.5 and meta["plant_end"] == 10.625
    assert meta["path"] == "F:/BROLL.MOV" and meta["nodeId"] == "project-item-42"


def test_expected_end_usa_fim_real_e_nao_endereco_de_meio_frame():
    meio = 0.5 / 24
    xml, meta = build_rhythm_temp_xml(
        _source_xml(),
        {"track": 1, "start": 10.0, "end": 12.5,
         "timeline_start": 10.0 + meio, "timeline_end": 12.5 + meio,
         "plant_end": 10.625, "name": "BROLL.MOV", "path": "F:/BROLL.MOV",
         "temp_name": "DIR_MEIO_FRAME", "source_in": 1.0, "source_out": 2.25},
        {"id": "ritmo_meio_frame", "tipo": "slowmo_constante",
         "params": {"velocidade": 0.5}},
        24,
    )

    assert xml
    assert meta["duration_frames"] == 60
    assert meta["expected_end"] == 12.5
    assert meta["expected_end"] != pytest.approx(12.5 + meio)


def test_evento_diretor_ramp_out_linear_reusa_xml_video_only():
    xml, meta = build_rhythm_temp_xml(
        _source_xml(),
        {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV",
         "path": "F:/BROLL.MOV", "temp_name": "VIBE_RAMP_TMP_DIR_1"},
        {"id": "ritmo_out", "tipo": "speed_ramp_linear", "params": {
            "tipo": "speed_ramp_linear", "ponta": "out", "interpolacao": "linear",
            "velocidade_base": 1.0, "velocidade_extremo": 4.0,
            "transicao_frac": 0.2, "reverso": False, "boomerang": False,
        }},
        24,
    )
    root = ET.fromstring(xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    clip = root.find("./sequence/media/video/track[2]/clipitem")
    assert root.find("./sequence/media/audio") is None
    assert clip.findtext("start") == "0" and clip.findtext("end") == "60"
    keys = clip.findall("./filter/effect[effectid='timeremap']/parameter[parameterid='graphdict']/keyframe")
    assert any(k.findtext("pproRampStart") == "TRUE" for k in keys)
    assert meta["tipo"] == "speed_ramp_linear" and meta["name_suffix"] == " [RAMP]"


def test_evento_diretor_slowmo_constante_preserva_duracao_e_consume_metade():
    xml, meta = build_rhythm_temp_xml(
        _source_xml(),
        {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV",
         "path": "F:/BROLL.MOV", "temp_name": "VIBE_RAMP_TMP_DIR_2"},
        {"id": "ritmo_slow", "tipo": "slowmo_constante", "params": {
            "tipo": "slowmo_constante", "velocidade": 0.5,
            "interpolacao": "constante", "reverso": False, "boomerang": False,
        }},
        24,
    )
    root = ET.fromstring(xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    clip = root.find("./sequence/media/video/track[2]/clipitem")
    keys = clip.findall("./filter/effect[effectid='timeremap']/parameter[parameterid='graphdict']/keyframe")
    assert clip.findtext("end") == "60"
    assert clip.findtext("out") == "54"
    assert len(keys) == 2
    assert int(keys[1].findtext("when")) - int(keys[0].findtext("when")) == 60
    assert int(keys[1].findtext("value")) - int(keys[0].findtext("value")) == 30
    assert clip.findtext("./filter/effect[effectid='timeremap']/parameter[parameterid='variablespeed']/value") == "0"
    assert clip.findtext("./filter/effect[effectid='timeremap']/parameter[parameterid='speed']/value") == "50.000"
    assert "[VIBE_SLOWMO_V1]" in clip.findtext("./logginginfo/lognote")
    assert meta["duration_frames"] == 60 and meta["actual_speed_pct"] == 50
    assert meta["optical_flow"] is False


def test_eventos_diretor_in_e_out_sao_cumulativos_no_mesmo_clipe():
    target = {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV",
              "path": "F:/BROLL.MOV", "temp_name": "DIR_IN"}
    base = {"interpolacao": "linear", "velocidade_base": 1.0,
            "velocidade_extremo": 4.0, "transicao_frac": 0.15,
            "plato_f": 2, "reverso": False, "boomerang": False}
    xml_in, _ = build_rhythm_temp_xml(
        _source_xml(), target,
        {"id": "ritmo_in", "tipo": "speed_ramp_linear",
         "params": dict(base, ponta="in")}, 24)
    root_in = ET.fromstring(xml_in.split("<!DOCTYPE xmeml>\n", 1)[1])
    target_out = dict(target, start=0, end=2.5, temp_name="DIR_OUT")
    xml_out, meta = build_rhythm_temp_xml(
        root_in, target_out,
        {"id": "ritmo_out", "tipo": "speed_ramp_linear",
         "params": dict(base, ponta="out")}, 24)
    root_out = ET.fromstring(xml_out.split("<!DOCTYPE xmeml>\n", 1)[1])
    keys = root_out.findall(".//parameter[parameterid='graphdict']/keyframe")
    assert sum(k.findtext("pproRampStart") == "TRUE" for k in keys) == 2
    assert sum(k.findtext("pproRampEnd") == "TRUE" for k in keys) == 2
    assert meta["preserved_entry"] is True
    assert root_out.findtext("./sequence/media/video/track[2]/clipitem/end") == "60"
    note = root_out.findtext(".//clipitem/logginginfo/lognote")
    assert "[VIBE_RHYTHM_EVENT:ritmo_in]" in note
    assert "[VIBE_RHYTHM_EVENT:ritmo_out]" in note


def test_slowmo_e_rampa_nao_se_sobrescrevem_silenciosamente():
    target = {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV",
              "path": "F:/BROLL.MOV", "temp_name": "DIR_SLOW"}
    xml, _ = build_rhythm_temp_xml(
        _source_xml(), target,
        {"id": "ritmo_slow", "tipo": "slowmo_constante",
         "params": {"velocidade": 0.5}}, 24)
    slow_root = ET.fromstring(xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    target2 = dict(target, start=0, end=2.5, temp_name="DIR_RAMP")
    with pytest.raises(ValueError, match="slow motion constante"):
        build_rhythm_temp_xml(slow_root, target2, {
            "id": "ritmo_ramp",
            "tipo": "speed_ramp_linear", "params": {
                "ponta": "in", "interpolacao": "linear",
                "velocidade_extremo": 4.0}}, 24)
    with pytest.raises(ValueError, match="slow motion constante"):
        build_rhythm_temp_xml(slow_root, target2, {
            "id": "ritmo_slow_2",
            "tipo": "slowmo_constante", "params": {"velocidade": 0.4}}, 24)


def test_evento_diretor_rejeita_reverso_e_optical_flow_sem_autorizacao():
    target = {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV",
              "path": "F:/BROLL.MOV", "temp_name": "TMP"}
    with pytest.raises(ValueError, match="reverso/boomerang"):
        build_rhythm_temp_xml(_source_xml(), target, {
            "id": "ritmo_reverse",
            "tipo": "speed_ramp_linear", "params": {
                "ponta": "in", "interpolacao": "linear", "reverso": True}}, 24)
    with pytest.raises(ValueError, match="nao foi autorizado"):
        build_rhythm_temp_xml(_source_xml(), target, {
            "id": "ritmo_optical",
            "tipo": "slowmo_constante", "params": {
                "velocidade": 0.5, "optical_flow": True}}, 24)


def test_job_de_ritmo_usa_prefixo_proprio_e_retorno_verdadeiro(tmp_path):
    export = tmp_path / "sequencia.xml"
    ET.ElementTree(_source_xml()).write(export, encoding="unicode")
    result = run({
        "export_xml": str(export), "output_dir": str(tmp_path), "fps": 24,
        "output_prefix": "vibe_ritmo_clip",
        "targets": [{"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV",
                     "path": "F:/BROLL.MOV", "temp_name": "DIR_JOB"}],
        "rhythm_event": {"id": "ritmo_job", "tipo": "slowmo_constante", "params": {
            "velocidade": 0.5, "reverso": False, "boomerang": False}},
        "allow_optical_flow": False,
    })
    assert not result["skipped"] and len(result["generated"]) == 1
    assert Path(result["generated"][0]["xml"]).name.startswith("vibe_ritmo_clip_")
    assert result["rhythm_type"] == "slowmo_constante"


def test_evento_repetido_reconcilia_por_tag_sanitizada_sem_gerar_clone(tmp_path):
    event = {"id": "ritmo ç ] perigoso", "tipo": "slowmo_constante",
             "params": {"velocidade": 0.5}}
    target = {"track": 1, "start": 10, "end": 12.5, "name": "BROLL.MOV",
              "path": "F:/BROLL.MOV", "temp_name": "DIR_IDEMPOTENTE"}
    xml, meta = build_rhythm_temp_xml(_source_xml(), target, event, 24)
    first = ET.fromstring(xml.split("<!DOCTYPE xmeml>\n", 1)[1])
    note = first.findtext(".//clipitem/logginginfo/lognote")
    assert "[VIBE_SLOWMO_V1]" in note
    assert meta["event_tag"] in note
    assert "ç" not in meta["event_tag"] and "] perigoso" not in meta["event_tag"]

    again_target = dict(target, start=0, end=2.5, temp_name="DIR_IDEMPOTENTE_2")
    xml_again, again = build_rhythm_temp_xml(first, again_target, event, 24)
    assert xml_again == ""
    assert again["already_applied"] is True
    assert again["event_tag"] == meta["event_tag"]

    export = tmp_path / "sequencia_com_tag.xml"
    ET.ElementTree(first).write(export, encoding="unicode")
    result = run({
        "export_xml": str(export), "output_dir": str(tmp_path), "fps": 24,
        "output_prefix": "vibe_ritmo_again", "targets": [again_target],
        "rhythm_event": event,
    })
    assert result["generated"] == []
    assert result["skipped"][0]["already_applied"] is True
    assert not list(tmp_path.glob("vibe_ritmo_again_*.xml"))
