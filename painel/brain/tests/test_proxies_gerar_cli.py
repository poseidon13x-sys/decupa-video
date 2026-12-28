# -*- coding: utf-8 -*-
"""CLI do gerador de proxies (etapa 3 do Começar, 31/07): recebe uma LISTA de
originais, usa a MESMA prova de via da Preparação automática, emite PROGRESS
por arquivo e um RESUMO honesto no fim. Um clipe podre não derruba o lote."""
import json

from brain.proxies import gerar


def _resumo(capsys):
    out = capsys.readouterr().out
    linha = [ln for ln in out.splitlines() if ln.startswith("RESUMO ")][-1]
    return json.loads(linha[len("RESUMO "):]), out


def test_default_n1_e_identico_ao_serial_de_hoje(
        tmp_path, monkeypatch, capsys):
    """Sem flag, preserva inclusive o momento da linha: antes de gerar."""
    a = tmp_path / "A0001.MOV"
    b = tmp_path / "B0002.MOV"
    for caminho in (a, b):
        caminho.write_bytes(b"x")
    lista = tmp_path / "lista.txt"
    lista.write_text("\n".join([str(a), str(b)]), encoding="utf-8")

    monkeypatch.delenv("DECUPAR_PROXY_CONC", raising=False)
    monkeypatch.setattr(
        gerar.concorrencia, "resolver_n",
        lambda *_a, **_k: (_ for _ in ()).throw(
            AssertionError("o default 1 não pode rodar a prova de N")))
    monkeypatch.setattr(
        gerar.manifesto, "classificar", lambda _c: ("ok", {"largura": 1920}))
    monkeypatch.setattr(
        gerar.receita, "detectar_via", lambda *_a, **_k: "cpu")

    trechos = []

    def gerar_fake(original, _probe, _escala, _via):
        trechos.append(capsys.readouterr().out)
        return {"status": "ok", "proxy": None, "via": "cpu", "motivos": []}

    monkeypatch.setattr(gerar, "gerar_um", gerar_fake)

    assert gerar.main(["--lista", str(lista)]) == 0
    trechos.append(capsys.readouterr().out)

    assert trechos[:2] == [
        "PROGRESS 1/2 A0001.MOV\n",
        "PROGRESS 2/2 B0002.MOV\n",
    ]
    assert "".join(trechos) == (
        "PROGRESS 1/2 A0001.MOV\n"
        "PROGRESS 2/2 B0002.MOV\n"
        "RESUMO {\"total\": 2, \"ok\": 2, \"ja_existia\": 0, "
        "\"contingencia\": 0, \"falhas\": [], \"avisos\": [], "
        "\"vias\": {\"cpu\": 2}, \"mb_gerados\": 0.0}\n"
    )


def test_lista_gera_conta_e_resume(tmp_path, monkeypatch, capsys):
    a = tmp_path / "A0001.MOV"
    b = tmp_path / "B0002.MOV"
    c = tmp_path / "C0003.MOV"
    for p in (a, b, c):
        p.write_bytes(b"x")
    lista = tmp_path / "lista.txt"
    lista.write_text("\n".join([str(a), str(b), str(c)]), encoding="utf-8")

    monkeypatch.setattr(gerar.manifesto, "sondar",
                        lambda p, executar=None: {"largura": 1920, "altura": 1080})
    monkeypatch.setattr(gerar.receita, "detectar_via",
                        lambda origem=None, probe=None, executar=None: "cuda")
    respostas = {
        str(a): {"status": "ok", "proxy": "p", "via": "cuda", "motivos": []},
        str(b): {"status": "ja_existia", "proxy": "p", "via": "cuda", "motivos": []},
        str(c): {"status": "falha", "proxy": None, "via": "cpu", "motivos": ["deu ruim"]},
    }
    monkeypatch.setattr(gerar, "gerar_um",
                        lambda original, probe, escala, via: respostas[str(original)])

    assert gerar.main(["--lista", str(lista)]) == 0
    res, out = _resumo(capsys)
    assert out.count("PROGRESS ") == 3
    assert res["total"] == 3 and res["ok"] == 1 and res["ja_existia"] == 1
    assert res["vias"] == {"cuda": 1}          # só geração NOVA conta via
    assert res["falhas"] == [{"arquivo": "C0003.MOV", "motivos": ["deu ruim"]}]


def test_arquivo_sumido_vira_falha_leiga_sem_derrubar_o_lote(tmp_path, monkeypatch, capsys):
    a = tmp_path / "A0001.MOV"
    a.write_bytes(b"x")
    lista = tmp_path / "lista.txt"
    lista.write_text(str(a) + "\n" + str(tmp_path / "SUMIU.MOV"), encoding="utf-8")
    monkeypatch.setattr(gerar.manifesto, "sondar", lambda p, executar=None: {})
    monkeypatch.setattr(gerar.receita, "detectar_via",
                        lambda origem=None, probe=None, executar=None: "cpu")
    monkeypatch.setattr(gerar, "gerar_um",
                        lambda original, probe, escala, via:
                        {"status": "ok", "proxy": "p", "via": "cpu", "motivos": []})
    assert gerar.main(["--lista", str(lista)]) == 0
    res, _ = _resumo(capsys)
    assert res["ok"] == 1
    assert res["falhas"][0]["arquivo"] == "SUMIU.MOV"
    assert "disco" in res["falhas"][0]["motivos"][0]


def test_video_ilegivel_vira_recado_leigo_e_os_demais_seguem(
        tmp_path, monkeypatch, capsys):
    ruim = tmp_path / "gravacao_em_andamento.mp4"
    bom = tmp_path / "take_bom.mp4"
    ruim.write_bytes(b"arquivo ainda sem indice")
    bom.write_bytes(b"video valido")
    lista = tmp_path / "lista.txt"
    lista.write_text("\n".join([str(ruim), str(bom)]), encoding="utf-8")

    probe = {"largura": 1920, "altura": 1080}
    monkeypatch.setattr(
        gerar.manifesto, "sondar",
        lambda caminho, executar=None: None if caminho == str(ruim) else probe)
    monkeypatch.setattr(
        gerar.manifesto, "classificar",
        lambda caminho: ("ilegivel", None) if caminho == str(ruim) else ("ok", probe))
    monkeypatch.setattr(
        gerar.receita, "detectar_via",
        lambda origem=None, probe=None, executar=None: "cpu")

    chamados = []

    def gerar_fake(original, probe, escala, via):
        chamados.append(original)
        if original == str(ruim):
            return {
                "status": "falha", "proxy": None, "via": "cpu",
                "motivos": [str(ruim) + ": Invalid data found when processing input"],
            }
        return {"status": "ok", "proxy": "p", "via": "cpu", "motivos": []}

    monkeypatch.setattr(gerar, "gerar_um", gerar_fake)

    assert gerar.main(["--lista", str(lista)]) == 0
    res, out = _resumo(capsys)

    assert chamados == [str(bom)], "vídeo ilegível não deve chegar à transcodificação"
    assert res["ok"] == 1
    assert len(res["falhas"]) == 1
    assert res["falhas"][0]["arquivo"] == ruim.name
    motivo = " ".join(res["falhas"][0]["motivos"]).lower()
    for trecho in ("não consegui ler", "corrompido", "incompleto", "sendo gravado",
                   "formato não suportado", "demais arquivos seguem normalmente"):
        assert trecho in motivo
    assert "Invalid data found when processing input" not in out


def test_lista_ilegivel_e_vazia_respondem_leigo(tmp_path, capsys):
    assert gerar.main(["--lista", str(tmp_path / "nao-existe.txt")]) == 0
    res, _ = _resumo(capsys)
    assert "não consegui ler a lista" in res["erro"]
    vazia = tmp_path / "vazia.txt"
    vazia.write_text("  \n", encoding="utf-8")
    assert gerar.main(["--lista", str(vazia)]) == 0
    res2, _ = _resumo(capsys)
    assert "vazia" in res2["erro"]
