"""Pipeline de PRODUCAO do painel CEP — decupagem selecao-first de ponta a ponta.

Chamado pelo painel (main.js) com o manifest do coletar.jsx e a PASTA DE TRABALHO
(padrao: <dir do .prproj>\\_decupar; ou customizada). Tudo que o pipeline gera vive
nessa pasta:

    <pasta>\\analise\\flow_series\\*.json   series de movimento (permanente, ~KB)
    <pasta>\\analise\\fronteiras.json      shots+coalescer por fonte (permanente)
    <pasta>\\analise\\visao_ritmo.json     ritmo estimado por visao (permanente)
    <pasta>\\analise\\tags\\*.json         etiquetas de assunto (permanente)
    <pasta>\\sprites\\...                  mosaicos JPEG pra visao (TEMPORARIO —
                                           apagado no fim, a menos que --manter-sprites)
    <pasta>\\DECUPADO_OURO.xml (+_manifest.json)  a entrega

Custo de disco (medido no evento real, 32 min de material):
    pico ~3,5 MB/min de material (sprites JPEG durante a analise)
    permanente ~0,1 MB/min apos a limpeza
`--estimar` devolve so a estimativa em JSON (o painel mostra antes de rodar).

Analisa pelo PROXY quando existe (rapido); o XML linka SEMPRE o ORIGINAL.
Sem chave OpenRouter: roda em modo degradado (ritmo default, sem grupos por tema).
Progresso: linhas "PROGRESS <k>/<n> <etapa>" no stdout (contrato do painel v1).
"""
import argparse
import hashlib
import json
import math
import ntpath
import os
import re
import shutil
import statistics
import subprocess
import sys
import threading
import time
from collections import defaultdict
from concurrent.futures import (FIRST_COMPLETED, ProcessPoolExecutor,
                                ThreadPoolExecutor, as_completed, wait)

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from brain import acervos as ACV
from brain import decupar_ouro as D
from brain import take_meta
from brain.visao.cena_uid import atribuir_cena_uid
from brain.diretor_criativo import tempo_gravacao as _tg
from brain.of.flow import analisar_fluxo
from brain.of.shotcut import detectar_shots
from brain.of.coalescer import montar_takes
from brain.of.presets import (ErroPerfilDecupagem, load_preset,
                              normalizar_perfil_decupagem)
from brain.visao.sprite import montar_tile
from brain.visao import tag_take

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAL = os.path.join(RAIZ, "calibra")
MODEL_VISAO = "qwen/qwen3-vl-32b-instruct"

# coeficientes de disco MEDIDOS (evento real: 32,1 min de material)
COEF_PICO_MB_MIN = 3.5      # sprites JPEG + jsons durante a analise
COEF_PERM_MB_MIN = 0.10     # o que fica depois da limpeza
COEF_SPRITES_MB_MIN = 3.3   # parcela dos sprites (se --manter-sprites)
# v4: os sprites de TAKES (1 tile/take, incl. lixo) ficam permanentes pro navegador.
# Estimativa conservadora ~ a mesma ordem da parcela total de sprites (o ritmo, que e'
# apagado, e' 1 tile/fonte — poucos; os takes dominam a contagem).
COEF_SPRITES_TAKES_MB_MIN = 3.3
JANELA_HANDLE_S = 0.25


_PRINT_LOCK = threading.Lock()
_LOG_LOCK = threading.Lock()
_LOG_PATH = {"p": None}


def _ppro_ticks_do_xml(segundos, fps):
    """Mesmo arredondamento usado por ``xml_acervo.gerar_xml`` nos doadores."""
    frame = int(round(float(segundos) * float(fps)))
    return str(round(frame / float(fps) * D.TICKS))


def _escrever_json_atomico(path, dado, **kwargs):
    tmp = path + ".tmp"
    bak = path + ".bak"
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(dado, fh, **kwargs)
        if os.path.exists(path):
            try:
                shutil.copyfile(path, bak)
            except OSError:
                pass
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def _aplicacao_baseline(fontes):
    return {"baseline": True, "preset_base": "bruto",
            "fontes": sorted(set(str(f) for f in fontes if f))}


def _combinar_perfis_decupagem(velho, novo):
    """Histórico por fonte para acervos que somam rodadas com perfis distintos."""
    velho = velho if isinstance(velho, dict) else {}
    novo = novo if isinstance(novo, dict) else {}
    meta_velho = velho.get("perfil_decupagem")
    meta_novo = novo.get("perfil_decupagem")
    if not isinstance(meta_velho, dict) and not isinstance(meta_novo, dict):
        return None

    apps = []
    if isinstance(meta_velho, dict):
        apps.extend(meta_velho.get("aplicacoes") or [])
    else:
        apps.append(_aplicacao_baseline((velho.get("originais") or {}).keys()))
    if isinstance(meta_novo, dict):
        apps.extend(meta_novo.get("aplicacoes") or [])
    else:
        apps.append(_aplicacao_baseline((novo.get("originais") or {}).keys()))

    agrupadas = {}
    for app in apps:
        if not isinstance(app, dict):
            continue
        copia = dict(app)
        fontes = sorted(set(str(f) for f in (copia.pop("fontes", []) or []) if f))
        chave = json.dumps(copia, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        if chave not in agrupadas:
            agrupadas[chave] = dict(copia, fontes=[])
        agrupadas[chave]["fontes"] = sorted(set(agrupadas[chave]["fontes"] + fontes))
    return {"schema": 1, "preset_base": "bruto",
            "aplicacoes": [agrupadas[k] for k in sorted(agrupadas)]}


def _carimbar_perfil_decupagem(dados_man, perfil, fontes):
    if perfil is None:
        return dados_man
    dados_man["perfil_decupagem"] = {
        "schema": 1,
        "preset_base": "bruto",
        "aplicacoes": [{
            "perfil_id": perfil["id"],
            "projeto_id": perfil["projeto_id"],
            "revisao": perfil["revisao"],
            "deltas": dict(perfil["deltas"]),
            "fontes": sorted(set(str(f) for f in fontes if f)),
        }],
    }
    return dados_man


def marcar_origem_dos_takes(dados_man, manifesto_entrada):
    """Propaga o opt-in de Movimento sobre Fala até cada take entregue."""
    origem = str((manifesto_entrada or {}).get("origem_takes") or "").casefold()
    if origem != "fala":
        return dados_man
    dados_man["origem_takes"] = "fala"
    for chave in ("takes", "lixo"):
        for take in dados_man.get(chave) or []:
            if isinstance(take, dict):
                take["origem"] = "fala"
    return dados_man


def _gravar_entrega(pasta, prefixo, dados_man, ordem, somar=False):
    """A entrega da decupagem: manifesto + XML importavel. -> (man, xml, dados, pulados)

    O XML e' DERIVADO do manifesto que vai pro disco — inclusive do manifesto
    FUNDIDO, no modo somar. Era ao contrario: o XML era gravado ANTES da fusao,
    entao `ACERVO_<slug>.xml` saia com so' a decupagem NOVA enquanto o manifesto
    ao lado dele listava o acervo INTEIRO. O acervo ja' nascia torto, antes de
    chegar na biblioteca (a limitacao estava escrita em acervos.fundir).

    Como `fundir` mantem a `sequencia` do acervo VELHO, gerar depois tambem
    alinha a geometria: o XML projeta o manifesto que ficou no disco, nao o que
    a decupagem deste run tinha em maos.

    A recusa da fusao (colisao de cartao) sobe pro `rodar`, que imprime ABORT e
    sai com 3 — agora sem deixar XML pra tras, porque nada foi gravado ainda.

    ORDEM em modo tema: preservada de proposito. `montar_pilhas(..., "tema")`
    ordena por grupo de cena, o que o botao Reorganizar faz, mas o pipeline
    sempre emitiu na ordem dos candidatos. Mudar isso e' outra discussao — aqui
    so' a fonte do XML mudou, nao a ordenacao."""
    man_path = os.path.join(pasta, prefixo + "_manifest.json")
    xml_path = os.path.join(pasta, prefixo + ".xml")
    plano_path = os.path.join(pasta, prefixo + "_plano.json")
    pulados = []
    # Os dois campos ADITIVOS (versao do formato + impressao de conteudo dos
    # originais) sao carimbados ANTES da fusao: assim a impressao desta rodada
    # entra no mapa `conteudo` junto com a das rodadas anteriores, em vez de
    # sobrescrever. Nao encosta em take nenhum — a identidade (arquivo + entrada)
    # e' a mesma antes e depois; acervo sem os campos segue valido.
    ACV.carimbar(dados_man)
    if somar and os.path.exists(man_path):
        velho = _ler_manifesto_para_somar(man_path)
        perfis = _combinar_perfis_decupagem(velho, dados_man)
        dados_man, pulados = _fundir_manifestos(velho, dados_man)
        if perfis:
            dados_man["perfil_decupagem"] = perfis
    D.SEQ.update(dados_man.get("sequencia") or {})
    pilhas, _cron = D.montar_pilhas(dados_man, "cronologica")
    resolucoes = dados_man.get("resolucoes") or {}
    seq_nome = D.seq_nome_de(man_path)
    cronologico = (ordem == "cronologica")
    xml = D.gerar_xml(pilhas, resolucoes, seq_nome=seq_nome,
                      ordenar_cronologico=cronologico,
                      seq=dados_man.get("sequencia") or None,
                      orientacoes=dados_man.get("orientacoes") or None)
    # O PLANO NATIVO sai das MESMAS `pilhas` que o XML — e' a mesma timeline em
    # dados, pro painel montar o decupado reaproveitando os masters que ja' estao
    # no projeto em vez de re-importar o XMEML (o Premiere sempre re-importa a
    # midia citada no XML: medido 327 -> 302 itens depois do consolidateDuplicates).
    # Derivar os dois da mesma fonte e' o que impede o decupado nativo de divergir
    # do decupado importado quando a regra de ordenacao mudar.
    plano = D.plano_nativo(pilhas, resolucoes, seq_nome=seq_nome,
                           ordenar_cronologico=cronologico,
                           orientacoes=dados_man.get("orientacoes") or None,
                           seq=dados_man.get("sequencia") or None)
    # XML primeiro: e' o arquivo que o Premiere pode estar segurando aberto. Se a
    # troca dele falhar, o manifesto antigo continua de pe' junto do XML antigo.
    _escrever_texto_atomico(xml_path, xml)
    _escrever_json_atomico(man_path, dados_man, ensure_ascii=False, indent=1)
    # O plano e' ADITIVO: entrega sem ele (acervo antigo, regeracao de outro
    # caminho) continua valendo e cai na rota XMEML. Nunca derruba a entrega.
    #
    # Se a gravacao do plano falhar, o plano ANTIGO nao pode ficar: o XML ao lado
    # dele acabou de ser trocado, e a rota nativa monta o que o plano diz — o
    # editor veria o decupado da rodada ANTERIOR, calado. Sem plano ela cai na rota
    # XMEML, que le' o XML novo. Melhor um decupado certo pela rota velha do que um
    # decupado errado pela nova.
    try:
        _escrever_json_atomico(plano_path, plano, ensure_ascii=False, indent=1)
    except OSError:
        try:
            if os.path.exists(plano_path):
                os.remove(plano_path)
        except OSError:
            pass
    return man_path, xml_path, dados_man, pulados


def _escrever_texto_atomico(path, texto):
    tmp = path + ".tmp"
    bak = path + ".bak"
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(texto)
        if os.path.exists(path):
            try:
                shutil.copyfile(path, bak)
            except OSError:
                pass
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def _rotacionar_log(path):
    try:
        if os.path.getsize(path) < 10 * 1024 * 1024:
            return
        antigo = path + ".1"
        if os.path.exists(antigo):
            os.remove(antigo)
        os.replace(path, antigo)
    except OSError:
        pass


def _p(k, n, etapa):
    # PROGRESS e o contrato do painel (regex ^PROGRESS \d+/\d+ ...). Lock porque as
    # fases paralelas (B5/B6) podem imprimir de varios threads ao mesmo tempo.
    with _PRINT_LOCK:
        print(f"PROGRESS {k}/{n} {etapa}", flush=True)


def _log(ev):
    """Anexa um evento (dict) em analise/run_log.jsonl (telemetria de tempo/custo).
    Best-effort e silencioso: nunca interrompe o pipeline; codigo/painel velho ignora
    o arquivo (aditivo). NAO imprime no stdout (nao polui o contrato PROGRESS)."""
    p = _LOG_PATH["p"]
    if not p:
        return
    try:
        rec = dict(ev)
        rec.setdefault("ts", round(time.time(), 3))
        linha = json.dumps(rec, ensure_ascii=False)
        with _LOG_LOCK:
            _rotacionar_log(p)
            with open(p, "a", encoding="utf-8") as fh:
                fh.write(linha + "\n")
    except Exception:
        pass


def _conc(env, default):
    """Knob de concorrencia via ambiente; <=0/invalido -> default."""
    try:
        v = int(os.environ.get(env, "") or 0)
    except ValueError:
        v = 0
    return v if v > 0 else int(default)


_FFMPEG_SEM = {"s": None}
_FFMPEG_SEM_LOCK = threading.Lock()


def _ffmpeg_sem():
    """Semaforo GLOBAL de ffmpegs simultaneos (DECUPAR_FFMPEG_CONC, default 3).
    Lazy: criado no primeiro uso ja com o env da rodada (testavel). Double-checked
    lock: sem ele, threads concorrentes no primeiro uso criariam 2 semaforos e
    dobrariam o limite de ffmpeg na janela de init."""
    if _FFMPEG_SEM["s"] is None:
        with _FFMPEG_SEM_LOCK:
            if _FFMPEG_SEM["s"] is None:
                _FFMPEG_SEM["s"] = threading.BoundedSemaphore(_conc("DECUPAR_FFMPEG_CONC", 3))
    return _FFMPEG_SEM["s"]


def _aviso(msg):
    """print thread-safe: as fases paralelas (B5/B6) avisam de varios threads."""
    with _PRINT_LOCK:
        print(msg, flush=True)


def _cid(src, in_s):
    """id canonico de candidato: <src>@<in com 1 decimal> (nome de tag/sprite)."""
    return f"{src}@{in_s:.1f}"


def _caminho_canonico(path):
    """Identidade de mídia, nunca o basename. Aceita caminhos Windows no CI."""
    path = str(path or "").strip()
    if re.match(r"^[a-zA-Z]:[\\/]", path):
        return ntpath.normcase(ntpath.normpath(path))
    return os.path.normcase(os.path.normpath(path)).replace("\\", "/")


def _janelas_normalizadas(janelas):
    """Une só sobreposição/encosto; um buraco continua sendo um buraco."""
    if janelas is None:
        return None
    limpas = []
    for j in janelas:
        try:
            a = float(j.get("in")) if isinstance(j, dict) else float(j[0])
            b = float(j.get("out")) if isinstance(j, dict) else float(j[1])
        except (IndexError, TypeError, ValueError):
            continue
        if math.isfinite(a) and math.isfinite(b) and b > a:
            limpas.append((a, b))
    if not limpas:
        return []
    out = []
    for a, b in sorted(limpas):
        if out and a <= out[-1][1] + 1e-6:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


def _janela_chave(janelas):
    if janelas is None:
        return "arquivo_inteiro"
    bruto = ";".join(f"{a:.6f}:{b:.6f}" for a, b in janelas)
    return hashlib.sha256(bruto.encode("ascii")).hexdigest()[:16]


def _janelas_com_handle(janelas, dur, handle=JANELA_HANDLE_S):
    """Dá contexto curto ao detector sem unir dois trechos escolhidos."""
    if janelas is None:
        return None
    limite = max(0.0, float(dur or 0.0))
    return [(max(0.0, a - handle), min(limite, b + handle) if limite else b + handle)
            for a, b in janelas]


def _intervalos_relimitados(intervalos, janelas):
    if janelas is None:
        return list(intervalos)
    out = []
    for a, b in intervalos:
        for ini, fim in janelas:
            x, y = max(float(a), ini), min(float(b), fim)
            if y > x and (x, y) not in out:
                out.append((x, y))
    return out


def fontes_selecao(clipes):
    """Normaliza as fontes do manifesto, sem colidir C0001 de pastas diferentes.

    Manifestos antigos (sem ``janelas``) continuam significando o arquivo inteiro.
    O painel pode fornecer ``fonteId`` já resolvido; fora dele derivamos um sufixo
    estável do caminho canônico quando há basename repetido.
    """
    grupos = {}
    ordem = []
    for c in clipes:
        original = str(c.get("original") or c.get("orig") or "")
        if not original:
            continue
        canon = _caminho_canonico(original)
        if canon not in grupos:
            grupos[canon] = {"original": original, "proxy": c.get("proxy") or None,
                             "canon": canon, "janelas": None,
                             "tem_janelas": False, "fonteId": c.get("fonteId") or ""}
            ordem.append(canon)
        g = grupos[canon]
        if not g["proxy"] and c.get("proxy"):
            g["proxy"] = c["proxy"]
        if "janelas" in c:
            g["tem_janelas"] = True
            novas = _janelas_normalizadas(c.get("janelas")) or []
            g["janelas"] = (g["janelas"] or []) + novas
    bases = defaultdict(list)
    for canon in ordem:
        bases[os.path.splitext(ntpath.basename(grupos[canon]["original"]))[0].casefold()].append(canon)
    usados = set()
    out = []
    for canon in ordem:
        g = grupos[canon]
        base = os.path.splitext(ntpath.basename(g["original"]))[0]
        candidato = str(g["fonteId"] or "")
        if not candidato:
            candidato = base if len(bases[base.casefold()]) == 1 else (
                base + "__" + hashlib.sha256(canon.encode("utf-8")).hexdigest()[:10])
        # Backstop para manifesto externo malformado ou uma colisão de hash improvável.
        unico, n = candidato, 2
        while unico in usados:
            unico = candidato + "_" + str(n)
            n += 1
        usados.add(unico)
        janelas = _janelas_normalizadas(g["janelas"]) if g["tem_janelas"] else None
        out.append({"id": unico, "analise": g["proxy"] or g["original"],
                    "original": g["original"], "proxy": g["proxy"],
                    "canon": canon, "janelas": janelas,
                    "janela_chave": _janela_chave(janelas)})
    return out


def _resolver_perfil_decupagem(entrada, manifest):
    """Aceita o objeto do ProjectStore ou o JSON temporário que a F13b passará."""
    if entrada is None or entrada == "":
        return None
    if isinstance(entrada, (str, os.PathLike)):
        try:
            with open(entrada, encoding="utf-8") as fh:
                perfil = json.load(fh)
        except (OSError, ValueError) as exc:
            raise ErroPerfilDecupagem(
                f"não consegui ler o perfil de decupagem: {exc}") from exc
    elif isinstance(entrada, dict):
        perfil = entrada
    else:
        raise ErroPerfilDecupagem("o perfil de decupagem precisa ser um objeto ou arquivo JSON")
    projeto_id = str((manifest or {}).get("projeto_id") or "").strip()
    if not projeto_id:
        raise ErroPerfilDecupagem(
            "não consegui confirmar o projeto deste perfil; nenhum ajuste foi aplicado")
    return normalizar_perfil_decupagem(perfil, projeto_id=projeto_id)


def _caminho_fronteiras(pasta_analise, perfil):
    """Baseline mantém o caminho histórico; perfil nunca envenena esse cache."""
    if perfil is None:
        return os.path.join(pasta_analise, "fronteiras.json")
    contrato = {k: perfil[k] for k in
                ("schema", "id", "projeto_id", "revisao", "preset_base", "deltas")}
    bruto = json.dumps(contrato, ensure_ascii=False, sort_keys=True,
                       separators=(",", ":")).encode("utf-8")
    chave = hashlib.sha256(bruto).hexdigest()[:16]
    return os.path.join(pasta_analise, "perfis_decupagem", chave, "fronteiras.json")


def _validar_gate_midias_perfil(fontes, perfil, permitir_originais=False):
    if perfil is None or permitir_originais:
        return
    sem_proxy = [f["id"] for f in fontes if not f.get("proxy")]
    if sem_proxy:
        trecho = ", ".join(sem_proxy[:6]) + ("..." if len(sem_proxy) > 6 else "")
        raise ErroPerfilDecupagem(
            "o perfil precisa recalcular fronteiras, mas estas fontes não têm proxy: "
            + trecho + ". Gere os proxies ou confirme explicitamente o uso dos originais.")


def cache_fonte_valido(fonte, fronteiras, visao, flow_dir):
    """Cache só vale para a mesma seleção; legado só vale para arquivo inteiro."""
    fid, chave = fonte["id"], fonte.get("janela_chave", "arquivo_inteiro")
    if not os.path.exists(os.path.join(flow_dir, fid + ".json")):
        return False
    fr, vr = fronteiras.get(fid), visao.get(fid)
    if not fr or not vr:
        return False
    if chave == "arquivo_inteiro":
        return fr.get("janela_chave", chave) == chave and vr.get("janela_chave", chave) == chave
    return fr.get("janela_chave") == chave and vr.get("janela_chave") == chave


def _tile_ritmo_path(sprites_dir, fonte):
    """Tile de ritmo não cruza seleções diferentes da mesma fonte."""
    chave = fonte.get("janela_chave", "arquivo_inteiro")
    sufixo = "" if chave == "arquivo_inteiro" else "__" + chave
    return os.path.join(sprites_dir, "ritmo", fonte["id"] + sufixo + ".jpg")


def _evento_fonte(fid, estado, dt_ms=None):
    """Linha aditiva 'FONTE {json}' no stdout (B7): estados movimento_ok |
    ritmo_ok | cache | erro. Painel v4 consome via aoLinha; consumidores
    antigos ignoram. dt_ms tambem vai pro run_log (telemetria por fonte)."""
    d = {"id": fid, "estado": estado}
    if dt_ms is not None:
        d["dt_ms"] = int(dt_ms)
    with _PRINT_LOCK:
        print("FONTE " + json.dumps(d, ensure_ascii=False), flush=True)
    _log(dict(d, fase="fonte"))


def _emitir_cand(pasta, cid, c, t):
    """Linha aditiva 'CAND {json}' por etiqueta concluida (onda 2). t=None
    (degradado/falha) emite campos nulos — o card provisorio mostra o sprite."""
    t = t or {}
    rel = "sprites/takes/" + cid.replace("@", "_") + ".jpg"
    if not os.path.exists(os.path.join(pasta, rel.replace("/", os.sep))):
        rel = None
    d = {"cid": cid, "src": c["src"], "in": c["in"], "out": c["out"],
         "local": t.get("local"), "sujeito": t.get("sujeito"),
         "balde": t.get("balde"), "sprite": rel}
    if c.get("orig"):
        d["fonteId"] = c["src"]
        d["orig"] = c["orig"]
    with _PRINT_LOCK:
        print("CAND " + json.dumps(d, ensure_ascii=False), flush=True)


def _etiquetar_paralelo(cands, tag_fn, emit, vlm_conc,
                        rotulo="analisando takes com IA"):
    """ONDA 2 (B5): roda tag_fn(c) numa ThreadPool de vlm_conc workers.
    Workers computam (sprite ffmpeg + VLM, caches por-cid); o LOOP PRINCIPAL
    emite progresso/eventos e agrega -> {cid: tag_com_local}. Falha de um
    candidato = AVISO e segue (etiqueta None, semantica atual)."""
    tags = {}
    M = len(cands)
    _p(0, M, rotulo)
    if not M:
        return tags
    with ThreadPoolExecutor(max_workers=vlm_conc) as tp:
        futs = {tp.submit(tag_fn, c): c for c in cands}
        feito = 0
        for fu in as_completed(futs):
            c = futs[fu]
            cid = _cid(c["src"], c["in"])
            try:
                t = fu.result()
            except Exception as e:
                _aviso(f"AVISO tag {cid}: {str(e)[:80]}")
                t = None
            feito += 1
            _p(feito, M, rotulo)
            if emit:
                emit(cid, c, t)
            if isinstance(t, dict) and t.get("local"):
                tags[cid] = t
    return tags


def _pid_vivo(pid):
    """True se o processo existe. Windows: tasklist (ATENCAO: os.kill(pid,0) no Windows
    TERMINA o processo, nao pode usar). Na duvida assume VIVO — nunca rouba a trava de
    um processo real."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if pid <= 0:
        return False
    if os.name == "nt":
        try:
            out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"],
                                 capture_output=True, text=True, timeout=5).stdout or ""
            return "python" in out.lower()
        except Exception:
            return True
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except OSError:
        return True


def _travar(pasta):
    """Grava analise/.lock com o PID REAL deste python (nao o launcher 'py -3.12'),
    pro cancelamento do painel matar o processo certo — taskkill /T no launcher NAO
    alcanca o filho python, e era essa a fonte dos orfaos. Se ja existe trava de um
    PID VIVO -> rodada duplicada, ABORTA (backstop; o painel tambem trava antes).
    PID morto = orfao de um cancelamento anterior -> assume a trava e segue."""
    an = os.path.join(pasta, "analise")
    os.makedirs(an, exist_ok=True)
    lock = os.path.join(an, ".lock")
    if os.path.exists(lock):
        try:
            velho = json.load(open(lock, encoding="utf-8"))
        except Exception:
            velho = {}
        pv = velho.get("pid")
        if pv and pv != os.getpid():
            # se ainda vivo, pode ser um cancelamento EM ANDAMENTO (o painel mata o
            # processo anterior de forma assincrona) — espera ele morrer ate ~5s antes
            # de concluir que e uma rodada duplicada REAL. Absorve a corrida cancel->rerun.
            fim = time.time() + 5.0
            while _pid_vivo(pv) and time.time() < fim:
                time.sleep(0.3)
            if _pid_vivo(pv):
                print(f"ABORT ja existe uma decupagem rodando neste projeto (pid {pv})", flush=True)
                sys.exit(3)
    _escrever_json_atomico(lock, {"pid": os.getpid(), "iniciado": round(time.time(), 3)})

    def _destravar():
        try:
            atual = json.load(open(lock, encoding="utf-8"))
            if atual.get("pid") == os.getpid():
                os.remove(lock)
        except Exception:
            pass
    import atexit
    atexit.register(_destravar)
    return lock


def _prefixo_saida(saida_prefixo, acervo_nome, mapa, pasta=None):
    """Prefixo do XML/manifest. Sem nome de acervo (ou fora da decupagem oficial),
    mantém EXATAMENTE o comportamento de hoje — é o invariante que segura o resto
    do sistema. Com nome, vira ACERVO_<slug>."""
    if saida_prefixo != "DECUPADO_OURO" or not acervo_nome:
        return saida_prefixo
    arq = ACV.nome_arquivo(acervo_nome, mapa, pasta)
    return arq[: -len(ACV.SUFIXO)]


def _metadados_manifesto_selecao(dados_man, entrada_selecao, clipes=None):
    """Carimba a entrega normal vinda da selecao, sem alterar manifestos legados."""
    if not entrada_selecao:
        return dados_man
    dados_man["entrada"] = {"schema": 1, "tipo": "selecao_timeline"}
    # P4 usa estas mesmas janelas para limitar a fala ao gesto original. Elas
    # nao sao uma segunda captura nem uma leitura do bruto fora da selecao.
    if isinstance(clipes, list):
        dados_man["entrada"]["fontes"] = [{
            "fonteId": c.get("fonteId", c.get("id")), "original": c.get("original"),
            "proxy": c.get("proxy"), "janelas": c.get("janelas") or [],
        } for c in clipes if isinstance(c, dict) and c.get("original")]
    dados_man["movimento"] = {
        "schema": 1,
        "estado": "concluido",
        "vazio": not bool((dados_man.get("takes") or []) + (dados_man.get("lixo") or [])),
    }
    return dados_man


def _registrar_acervo_entrega(pasta, nome, man_path, registrar_sem_ativar=False):
    """Registra a entrega nomeada; a selecao nova entra sem tomar o acervo ativo."""
    ACV.registrar(pasta, nome, man_path, ativar=not registrar_sem_ativar)


# a implementacao mudou de casa (brain/acervos.py): a biblioteca de acervos funde
# igual e nao pode arrastar numpy/visao so por isto. Os nomes continuam aqui porque
# e o que a suite, o corpo de `rodar` e o painel ja chamam.
ErroDeAcervo = ACV.ErroDeAcervo
_norm_caminho = ACV._norm_caminho


def _ler_manifesto_para_somar(man_path):
    """Lê o acervo existente pro modo 'somar'.

    Falha de leitura (lock do antivírus/Premiere, drive de rede, JSON truncado) NÃO
    pode virar 'refazer' em silêncio — isso substituiria um acervo bom pela decupagem
    nova. Aborta e deixa a escolha de recomeçar com o editor."""
    try:
        with open(man_path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception as e:
        raise ErroDeAcervo(
            "não consegui ler o acervo existente ({}): {}. Nada foi gravado. "
            "Feche o Premiere e tente de novo; se quiser mesmo recomeçar este "
            "acervo do zero, escolha \"refazer\".".format(os.path.basename(man_path), e))


_fundir_manifestos = ACV.fundir


def _registrar_memoria(pasta, campo, manifest_path, identidade=None):
    """Merge do caminho do manifest em <pasta>/vibe_projeto.json (memoria unica do
    painel DECUPA.VIDEO). Cria o arquivo se faltar; preserva as outras chaves. Carimba a
    identidade do dono (id/nome) como fallback — o painel refina donoPath depois."""
    mp = os.path.join(pasta, "vibe_projeto.json")
    try:
        mem = json.load(open(mp, encoding="utf-8")) if os.path.exists(mp) else {}
    except Exception:
        try:
            mem = json.load(open(mp + ".bak", encoding="utf-8"))
        except Exception:
            mem = {}
    mem.setdefault("versao", 1)
    dec = mem.get("decupagens")
    if not isinstance(dec, dict):
        dec = mem["decupagens"] = {}
    # grava RELATIVO quando o manifest mora na propria pasta: a pasta de trabalho
    # e auto-contida (sobrevive a migracao/adocao/copia pra outro lugar)
    p_abs = os.path.abspath(manifest_path)
    if os.path.dirname(p_abs) == os.path.abspath(pasta):
        dec[campo] = os.path.basename(p_abs)
    else:
        dec[campo] = manifest_path
    if identidade and (identidade.get("id") or identidade.get("donoNome")):
        ident = mem.get("identidade")
        if not isinstance(ident, dict):
            ident = mem["identidade"] = {}
        if identidade.get("id"):
            ident["id"] = identidade["id"]
        if identidade.get("donoNome"):
            ident["donoNome"] = identidade["donoNome"]
        ident.setdefault("fonte", "brain")
    _escrever_json_atomico(mp, mem, ensure_ascii=False, indent=1)


def _dur_fps(path):
    import cv2
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 0
    frames = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
    cap.release()
    return (frames / fps if fps > 0 else 0.0), fps


def _mov_worker(f, preset):
    """ONDA 1 (B6) — worker de movimento (ProcessPool). Top-level e picklavel
    (spawn do Windows). COMPUTA E RETORNA — nao grava nenhum JSON compartilhado
    (escritor unico e o processo principal)."""
    t0 = time.time()
    dur, fps = _dur_fps(f["analise"])
    janelas = f.get("janelas")
    janelas_analise = _janelas_com_handle(janelas, dur)
    if janelas is None:
        fl = analisar_fluxo(f["analise"], flow_scale=480, target_fps=10)
        shots_analise = detectar_shots(
            f["analise"], corte_min_seg=preset["corte_min_seg"])
    else:
        fl = analisar_fluxo(f["analise"], flow_scale=480, target_fps=10, janelas=janelas_analise)
        shots_analise = detectar_shots(
            f["analise"], janelas=janelas_analise,
            corte_min_seg=preset["corte_min_seg"])
    shots = _intervalos_relimitados(shots_analise, janelas)
    fr = fl["frames"]
    fps_am = fl["fps"] / max(1, round(fl["fps"] / 10.0))
    serie = {"fps_video": fl["fps"], "fps_amostra": fps_am,
             "t": [round(x["frame_index"] / fl["fps"], 3) for x in fr],
             "mag": [round(float(x["magnitude"]), 4) for x in fr],
             "h": [round(float(x["mean_h"]), 4) for x in fr],
             "v": [round(float(x["mean_v"]), 4) for x in fr],
             "div": [round(float(x["divergence"]), 4) for x in fr],
             "blur": [round(float(x["blur"]), 1) for x in fr],
             "regvar": [round(float(np.std(x["region_magnitudes"]) /
                                    (np.mean(x["region_magnitudes"]) + 1e-6)), 4) for x in fr]}
    if janelas is None:
        takes = montar_takes(fl, shots, preset)
    else:
        takes = []
        for pos, (a, b) in enumerate(janelas):
            ha, hb = janelas_analise[pos]
            frames_janela = [x for x in fr if ha <= x["frame_index"] / fl["fps"] < hb]
            shots_janela = [(max(ha, x), min(hb, y)) for x, y in shots_analise
                             if min(hb, y) > max(ha, x)]
            if not frames_janela or not shots_janela:
                continue
            fluxo_janela = dict(fl)
            fluxo_janela["frames"] = frames_janela
            for take in montar_takes(fluxo_janela, shots_janela, preset):
                ini, fim = max(float(take["in"]), a), min(float(take["out"]), b)
                if fim > ini:
                    novo = dict(take)
                    novo.update({"in": ini, "out": fim})
                    takes.append(novo)
    ent = {"dur": dur, "fps": fps, "shots": shots,
           "coalescer": [[t["in"], t["out"]] for t in takes],
           "coalescer_mov": [{"in": round(t["in"], 3), "out": round(t["out"], 3),
                              "motion_type": t["motion_type"],
                              "confidence": round(t["confidence"], 4)}
                             for t in takes], "janelas": janelas}
    return f["id"], serie, ent, int((time.time() - t0) * 1000)


def _ritmo_worker(fid, analise, dur, tile, tem_visao, janelas=None):
    """ONDA 1 — worker de ritmo (ThreadPool): tile ffmpeg (semaforo global) +
    VLM. Falha de VLM -> AVISO e ritmo default (semantica atual); falha do
    ffmpeg do tile propaga (fatal, como hoje). Retorna — quem grava
    visao_ritmo.json e o processo principal."""
    t0 = time.time()
    r = {}
    dur_util = dur if janelas is None else sum(max(0.0, b - a) for a, b in janelas)
    # Um tile contínuo entre duas janelas distantes mostraria material que o editor
    # não selecionou. Neste caso usa o fallback local pela duração escolhida.
    pode_montar_tile = janelas is None or len(janelas) == 1
    if tem_visao and pode_montar_tile:
        tile_in, tile_dur = (0.0, dur) if janelas is None else (
            janelas[0][0], janelas[0][1] - janelas[0][0])
        if not os.path.exists(tile):
            with _ffmpeg_sem():
                montar_tile(analise, tile_in, tile_dur, tile, n=24, cols=6, cell_w=420)
        try:
            r = _visao_json(tile, PROMPT_RITMO.format(dur=dur_util),
                            [("n_takes", r'"n_takes"\s*:\s*(\d{1,3})', int),
                             ("dur_tipica_s", r'"dur_tipica_s"\s*:\s*(\d{1,3}(?:\.\d+)?)', float)])
        except Exception as e:
            _aviso(f"AVISO ritmo {fid}: {str(e)[:80]}")
            r = {}
    ent = {"n_takes": int(r.get("n_takes") or max(1, round(dur_util / 4.0))),
           "dur_tipica_s": float(r.get("dur_tipica_s") or 4.0)}
    return fid, ent, int((time.time() - t0) * 1000)


def _onda1(fontes, fron, vis, fron_path, vr_path, fsd, spd, preset, tem_visao):
    """ONDA 1 (B6 + metade do B5): movimento em ProcessPool (DECUPAR_PROC_CONC)
    + ritmo em ThreadPool (DECUPAR_VLM_CONC), streaming por fonte. ESCRITOR
    UNICO: so este processo grava fronteiras.json / visao_ritmo.json /
    flow_series (workers computam e retornam) — preserva o crash-resume
    incremental sem lock de arquivo. PROGRESS k/n com n=2*fontes (contrato v1).
    Falha de fonte: FONTE erro + ERRO + RuntimeError (cancela pendentes e
    drena os pools; sem JSON meio-escrito)."""
    N = len(fontes)
    total = 2 * N
    feito = 0
    proc_conc = _conc("DECUPAR_PROC_CONC", max(1, (os.cpu_count() or 4) - 2))
    # 27/08: medido 4/8/12 no lote wp7e-dest — fases de IA 43 s → 19 s, sem 429;
    # o juiz tem backoff coletivo. A variável de ambiente continua mandando.
    vlm_conc = _conc("DECUPAR_VLM_CONC", 12)
    _log({"fase": "onda1_inicio", "fontes": N,
          "conc": {"proc": proc_conc, "vlm": vlm_conc,
                   "ffmpeg": _conc("DECUPAR_FFMPEG_CONC", 3)}})
    _p(0, total, "analisando fontes")

    prontos, so_ritmo, com_mov = [], [], []
    for f in fontes:
        mov_ok = os.path.exists(os.path.join(fsd, f"{f['id']}.json")) and f["id"] in fron
        completo = cache_fonte_valido(f, fron, vis, fsd)
        if completo:
            prontos.append(f)
        elif mov_ok and fron.get(f["id"], {}).get("janela_chave", "arquivo_inteiro") == f.get("janela_chave", "arquivo_inteiro"):
            so_ritmo.append(f)
        else:
            com_mov.append(f)
    for f in prontos:                        # cache total: pula os pools
        feito += 2
        _p(feito, total, "analisando fontes")
        _evento_fonte(f["id"], "cache", 0)
    for f in so_ritmo:                       # movimento cacheado: conta 1
        feito += 1
        _p(feito, total, "analisando fontes")
    if not (com_mov or so_ritmo):
        return

    pp = ProcessPoolExecutor(max_workers=proc_conc)
    tp = ThreadPoolExecutor(max_workers=vlm_conc)
    fut_mov, fut_rit = {}, {}

    def _sub_ritmo(f):
        fu = tp.submit(_ritmo_worker, f["id"], f["analise"], fron[f["id"]]["dur"],
                       _tile_ritmo_path(spd, f), tem_visao, f.get("janelas"))
        fut_rit[fu] = f
        return fu

    try:
        pendentes = set()
        for f in com_mov:
            fu = pp.submit(_mov_worker, f, preset)
            fut_mov[fu] = f
            pendentes.add(fu)
        for f in so_ritmo:
            pendentes.add(_sub_ritmo(f))
        while pendentes:
            done, pendentes = wait(pendentes, return_when=FIRST_COMPLETED)
            for fu in done:
                f = fut_mov.get(fu) or fut_rit.get(fu)
                try:
                    res = fu.result()
                except Exception as e:
                    _evento_fonte(f["id"], "erro")
                    _aviso(f"ERRO fonte {f['id']}: {str(e)[:200]}")
                    raise RuntimeError(f"fonte {f['id']} falhou na analise") from e
                if fu in fut_mov:            # movimento pronto -> grava + ritmo JA
                    fid, serie, ent, dt = res
                    _escrever_json_atomico(os.path.join(fsd, f"{fid}.json"), serie)
                    if f.get("janela_chave", "arquivo_inteiro") != "arquivo_inteiro":
                        ent["janela_chave"] = f["janela_chave"]
                    fron[fid] = ent
                    _escrever_json_atomico(fron_path, fron)
                    feito += 1
                    _p(feito, total, "analisando fontes")
                    _evento_fonte(fid, "movimento_ok", dt)
                    pendentes.add(_sub_ritmo(f))
                else:                        # ritmo pronto
                    fid, ent, dt = res
                    if f.get("janela_chave", "arquivo_inteiro") != "arquivo_inteiro":
                        ent["janela_chave"] = f["janela_chave"]
                    vis[fid] = ent
                    _escrever_json_atomico(vr_path, vis)
                    feito += 1
                    _p(feito, total, "analisando fontes")
                    _evento_fonte(fid, "ritmo_ok", dt)
    finally:
        pp.shutdown(wait=True, cancel_futures=True)   # cancela pendentes e drena
        tp.shutdown(wait=True, cancel_futures=True)


def estimar(manifest):
    """duracoes + estimativa de disco. Rapido (so metadata)."""
    tot_s = 0.0
    tot_bytes = 0
    for c in manifest["clipes"]:
        src = c.get("proxy") or c["original"]
        d, _ = _dur_fps(src)
        if d <= 0:
            d = max(0.0, (c.get("out_origem") or 0) - (c.get("in_origem") or 0))
        tot_s += d
        tot_bytes += int(c.get("bytes") or 0)
    minutos = tot_s / 60.0
    est = {
        "fontes": len(manifest["clipes"]),
        "minutos": round(minutos, 1),
        "bytes_videos": tot_bytes,
        "mb_pico": round(minutos * COEF_PICO_MB_MIN, 1),
        "mb_permanente": round(minutos * COEF_PERM_MB_MIN, 1),
        "mb_com_sprites": round(minutos * (COEF_PERM_MB_MIN + COEF_SPRITES_MB_MIN), 1),
        # v4: os sprites de TAKES agora ficam permanentes (asset do navegador de takes).
        "mb_sprites_takes": round(minutos * COEF_SPRITES_TAKES_MB_MIN, 1),
    }
    if tot_bytes > 0:
        est["pct_do_material_pico"] = round(100 * est["mb_pico"] * 1024 * 1024 / tot_bytes, 2)
    return est


def mapa_proxies(clipes):
    """{fonte_id: caminho_proxy | None}, na mesma identidade de `originais`."""
    return {f["id"]: f["proxy"] for f in fontes_selecao(clipes)}


def _dir_mb(d):
    """Tamanho total (MB) dos arquivos diretos de um diretorio (0 se nao existir)."""
    if not os.path.isdir(d):
        return 0.0
    tot = 0
    for nome in os.listdir(d):
        p = os.path.join(d, nome)
        if os.path.isfile(p):
            tot += os.path.getsize(p)
    return round(tot / 1024 / 1024, 1)


# ---------------- visao (qwen via OpenRouter, com fallback degradado) ----------------
def _visao_disponivel():
    try:
        from brain.visao.juiz_openrouter import _key
        return bool(_key())
    except Exception:
        return False


PROMPT_RITMO = """Voce e um editor de video experiente. O mosaico tem 24 frames uniformes
cobrindo um clipe BRUTO inteiro de {dur:.0f}s de um evento (camera na mao/gimbal).
Estime como um editor decuparia em TAKES (unidades continuas de movimento/momento).
Responda APENAS JSON, numeros INTEIROS/decimais simples:
{{"n_takes": <int>, "dur_tipica_s": <float>}}"""

# A etiqueta por take agora usa o prompt COMBINADO expandido de brain/visao/tag_take.py
# (local+sujeito+framing+balde+movimento_motivado+peak_frac+tema+gente numa unica
# chamada). O PROMPT_RITMO abaixo continua usando _visao_json (regex simples).


def _visao_json(png, prompt, campos):
    # cache por CONTEUDO (prompt+jpeg): re-runs e o A/B ficam ~gratis e deterministicos.
    from brain.visao.juiz_openrouter import _img_part, post_com_cache
    chave = prompt.encode("utf-8") + open(png, "rb").read()
    resp = post_com_cache(MODEL_VISAO, [{"type": "text", "text": prompt}, _img_part(png)], chave)
    txt = resp["choices"][0]["message"]["content"]
    out = {}
    for campo, rx, conv in campos:
        m = re.search(rx, txt)
        if m:
            out[campo] = conv(m.group(1))
    return out


# ---------------- etapas ----------------
def rodar(manifest_path, pasta, orc_ouro_min, ordem, manter_sprites,
          emitir_takes=False, saida_prefixo="DECUPADO_OURO",
          somente_analise=False,
          acervo_nome="", acervo_modo="refazer", entrada_selecao=False,
          registrar_sem_ativar=False, perfil_decupagem=None,
          permitir_originais_perfil=False):
    manifest = json.load(open(manifest_path, encoding="utf-8"))
    perfil_decupagem = _resolver_perfil_decupagem(perfil_decupagem, manifest)
    fontes_perfil = None
    if perfil_decupagem is not None:
        # Gate ANTES da trava e de qualquer análise: sem proxy, só passa com a
        # confirmação explícita que a F13b dará após o consentimento do editor.
        fontes_perfil = fontes_selecao(manifest["clipes"])
        _validar_gate_midias_perfil(
            fontes_perfil, perfil_decupagem, permitir_originais_perfil)
    an = os.path.join(pasta, "analise")
    fsd = os.path.join(an, "flow_series")
    spd = os.path.join(pasta, "sprites")
    tagd = os.path.join(an, "tags")
    for d in (fsd, spd, tagd, os.path.join(spd, "ritmo"), os.path.join(spd, "takes")):
        os.makedirs(d, exist_ok=True)

    # trava PID (cancelamento robusto + anti-duplo-disparo) e telemetria de fase/custo.
    _travar(pasta)
    _LOG_PATH["p"] = os.path.join(an, "run_log.jsonl")
    try:
        import brain.visao.juiz_openrouter as _juiz
        _juiz.TELEMETRIA = lambda d: _log(dict(d, fase="openrouter"))
    except Exception:
        pass
    _t_fase = time.time()
    _log({"fase": "inicio", "fontes": len(manifest["clipes"]),
          "ordem": ordem, "prefixo": saida_prefixo})

    fontes = fontes_perfil if fontes_perfil is not None else fontes_selecao(manifest["clipes"])
    origem = {f["id"]: f["analise"] for f in fontes}        # fonte_id -> arquivo p/ sprites
    orig_de = {f["id"]: f["original"] for f in fontes}
    proxy_de = mapa_proxies(manifest["clipes"])             # id-base -> proxy | None (v4)
    N = len(fontes)
    tem_visao = _visao_disponivel()
    if not tem_visao:
        print("AVISO: sem chave OpenRouter — modo degradado (ritmo default, sem grupos)", flush=True)

    # 1-4) ONDA 1 (B6+B5): movimento em ProcessPool + ritmo em ThreadPool,
    #      streaming por fonte. Caches, escritor e crash-resume identicos ao
    #      sequencial (escritor unico no processo principal).
    preset = (load_preset("bruto") if perfil_decupagem is None else
              load_preset("bruto", deltas=perfil_decupagem["deltas"]))
    fron_path = _caminho_fronteiras(an, perfil_decupagem)
    if perfil_decupagem is not None:
        os.makedirs(os.path.dirname(fron_path), exist_ok=True)
    fron = json.load(open(fron_path)) if os.path.exists(fron_path) else {}
    vr_path = os.path.join(an, "visao_ritmo.json")
    vis = json.load(open(vr_path)) if os.path.exists(vr_path) else {}
    _onda1(fontes, fron, vis, fron_path, vr_path, fsd, spd, preset, tem_visao)
    _log({"fase": "onda1", "dt_ms": int((time.time() - _t_fase) * 1000), "fontes": N})
    if somente_analise:
        # Modo vigia: aquece apenas os caches permanentes por fonte. A escolha
        # comparativa do ouro, o XML e a memoria ficam para UMA rodada normal,
        # quando o lote decidido pelo editor estiver completo.
        print(json.dumps({"analisadas": N}), flush=True)
        return None
    _t_fase = time.time()

    # 5) pool + score (perfil aprendido do gabarito)
    mod = D.carregar_modelo(CAL)          # Onda 1.3: prefere e8_modelo_v2.json (fallback v1)
    cache = {f["id"]: fron[f["id"]] for f in fontes}
    _p(0, max(1, len(cache)), "pontuando candidatos")
    cand = D.pontuar(cache, vis, mod, fsd,
                     janelas_por_fonte={f["id"]: f["janelas"] for f in fontes if f["janelas"] is not None},
                     on_prog=lambda i, n: _p(i, n, "pontuando candidatos"))
    for c in cand:
        c["orig"] = orig_de[c["src"]]
    _log({"fase": "candidatos", "dt_ms": int((time.time() - _t_fase) * 1000), "cand": len(cand)})
    _t_fase = time.time()

    # ---- helpers de sprite + visao + series por take (cid = _cid, nivel de modulo) ----
    def sprite_do(cid, src_path, in_s, out_s):
        """Gera (ou reusa) o tile 4x3 do take em sprites/takes/ com nome ESTAVEL
        <src>_<in:.1f>.jpg. -> caminho RELATIVO a pasta (pro navegador) ou None.
        Independe da visao — o navegador precisa do sprite mesmo em modo degradado."""
        rel = "sprites/takes/" + cid.replace("@", "_") + ".jpg"
        full = os.path.join(pasta, rel.replace("/", os.sep))
        if not os.path.exists(full):
            try:
                with _ffmpeg_sem():
                    montar_tile(src_path, in_s, max(0.1, out_s - in_s), full, n=12, cols=4, cell_w=420)
            except Exception as e:
                _aviso(f"AVISO sprite {cid}: {str(e)[:80]}")
                return None
        return rel

    def tag_cid(cid, src_path, in_s, out_s):
        """Etiqueta EXPANDIDA do take (cache por-cid em analise/tags/). Sem chave de
        visao -> None. Garante o sprite antes de julgar."""
        tp = os.path.join(tagd, cid.replace("@", "_") + ".json")
        if os.path.exists(tp):
            try:
                return json.load(open(tp, encoding="utf-8", errors="replace"))
            except Exception:
                pass
        if not tem_visao:
            return None
        rel = sprite_do(cid, src_path, in_s, out_s)
        if not rel:
            return None
        try:
            t = tag_take.julgar_take(os.path.join(pasta, rel.replace("/", os.sep)))
        except Exception as e:
            _aviso(f"AVISO tag {cid}: {str(e)[:80]}")
            return None
        if any(v is not None for v in t.values()):
            _escrever_json_atomico(tp, t, ensure_ascii=False)
        return t

    series = {}

    def serie_de(src):
        if src not in series:
            series[src] = json.load(open(os.path.join(fsd, f"{src}.json")))
        return series[src]

    def _campos_visao(tg):
        tg = tg or {}
        return {k: tg.get(k) for k in ("local", "sujeito", "framing", "balde",
                                       "movimento_motivado", "peak_frac", "tema", "gente",
                                       "cena", "foco", "camera", "subtipo")}

    # 6) etiquetas de assunto dos concorrentes ao ouro (top disjunto ate 1.6x orcamento)
    #    -> grupos. Visao EXPANDIDA: local/sujeito alimentam os grupos; os demais campos
    #    (framing/balde/tema/gente/...) ficam no cache pro manifest reusar.
    orc_s = orc_ouro_min * 60.0
    gmap, tags_por_cand = {}, {}
    vlm_conc = _conc("DECUPAR_VLM_CONC", 12)
    _p(0, 1, "classificando takes")
    if tem_visao:
        top = _top_disjunto(cand, orc_s * 1.6)
        M = len(top)
        _log({"fase": "assuntos_inicio", "top": M,
              "conc": {"vlm": vlm_conc, "ffmpeg": _conc("DECUPAR_FFMPEG_CONC", 3)}})
        tags_por_cand = _etiquetar_paralelo(
            top,
            lambda c: tag_cid(_cid(c["src"], c["in"]), origem[c["src"]], c["in"], c["out"]),
            lambda cid, c, t: _emitir_cand(pasta, cid, c, t),
            vlm_conc)
        gmap = _agrupar(tags_por_cand, [f["id"] for f in fontes])
        _log({"fase": "assuntos", "dt_ms": int((time.time() - _t_fase) * 1000), "top": M})
        _t_fase = time.time()

    # 7) selecao final + XML + manifest (com metadados por take pro navegador v4)
    # veto semantico (Onda 2.3): candidato cuja visao viu a lente CACANDO foco
    # herda o campo e cai no _reprovado de selecionar (soma ao gate de blur)
    for c in cand:
        t = tags_por_cand.get(_cid(c["src"], c["in"]))
        if t and t.get("foco"):
            c["foco"] = t["foco"]
    escolhidos = D.selecionar(cand, cache, orc_s, 6 * 60.0,
                              grupos={_k(c): gmap.get(_cid(c["src"], c["in"]))
                                      for c in cand} if gmap else None)
    lixo = D.complemento_lixo(escolhidos, cache,
                              janelas_por_fonte={f["id"]: f["janelas"] for f in fontes if f["janelas"] is not None})
    _p(1, 1, "classificando takes")
    # ONDA 2 (B5) — prefetch da entrega: sprites/tags que ainda faltam (lixo e
    # eventuais escolhidos fora do top etiquetado) passam pela MESMA pool. Os
    # loops abaixo so leem cache -> ordem e conteudo do manifest IDENTICOS aos
    # da versao sequencial. Nao emite CAND (a verdade final chega pelo manifest).
    def _prep(c):
        cid = _cid(c["src"], c["in"])
        if tem_visao:
            tag_cid(cid, origem[c["src"]], c["in"], c["out"])
        else:
            sprite_do(cid, origem[c["src"]], c["in"], c["out"])
        return None
    entrega = list(escolhidos) + list(lixo)
    _etiquetar_paralelo(entrega, _prep, None, vlm_conc,
                        rotulo=("analisando takes com IA" if tem_visao else "gerando miniaturas"))
    total_ent = max(1, len(entrega))   # p/ progresso da montagem da entrega
    _p(0, total_ent, "montando entrega")
    feito_ent = 0
    seqinfo = manifest.get("sequencia") or {}
    if seqinfo:
        D.SEQ.update({k: seqinfo[k] for k in ("fps", "w", "h") if seqinfo.get(k)})

    blur_thr = preset.get("blur_threshold", 50.0)
    min_take = preset.get("min_take", preset.get("min_segment", 1.5))
    pilhas = {k: [] for k in D.ORDEM_TRACKS}
    takes_man = []
    for c in escolhidos:
        cid = _cid(c["src"], c["in"])
        tg = tag_cid(cid, origem[c["src"]], c["in"], c["out"]) if tem_visao else tags_por_cand.get(cid)
        vc = _campos_visao(tg)
        suj = D.sujeito_ascii(vc["sujeito"])
        pilhas[c["pilha"]].append({"orig": orig_de[c["src"]], "in": c["in"], "out": c["out"],
                                   "nome": c["src"] + (f"_{suj}" if suj else "")})
        mov, feats = take_meta.mov_de_serie(serie_de(c["src"]), c["in"], c["out"], fron[c["src"]]["dur"])
        mtype, mconf = take_meta.motion_do_coalescer(fron[c["src"]].get("coalescer_mov"), c["in"], c["out"])
        rec = {"fonteId": c["src"], "src": c["src"], "in": c["in"], "out": c["out"], "score": c["score"],
               "pilha": c["pilha"], "grupo": gmap.get(cid)}
        rec.update(vc)  # local, sujeito, framing, balde, movimento_motivado, peak_frac, tema, gente
        rec.update({"mov": mov, "mov_tags": take_meta.derivar_mov_tags(feats, mtype),
                    "motion_type": mtype, "motion_conf": mconf,
                    "proxy": proxy_de.get(c["src"]),
                    "sprite": sprite_do(cid, origem[c["src"]], c["in"], c["out"])})
        takes_man.append(rec)
        if emitir_takes:   # streaming pro painel (Modo Livre › Decupar seleção)
            print("TAKE " + json.dumps({"fonteId": c["src"], "src": c["src"], "orig": orig_de[c["src"]], "in": c["in"], "out": c["out"],
                                        "mediaInTicks": _ppro_ticks_do_xml(c["in"], D.SEQ["fps"]),
                                        "mediaOutTicks": _ppro_ticks_do_xml(c["out"], D.SEQ["fps"]),
                                        "pilha": c["pilha"], "score": c["score"]}), flush=True)
        feito_ent += 1
        _p(feito_ent, total_ent, "montando entrega")

    atribuir_cena_uid(takes_man)         # Onda 2.3: identidade de cena no manifest
    # hora de gravação (creation_time do ORIGINAL, nunca do proxy) -> liga o modo
    # cronológico do Diretor. Fail-soft: sem tag, o take fica sem hora e o cronológico
    # degrada honesto (ordem por nome). Cacheia por arquivo (não por take).
    try:
        _res_ts = _tg.enriquecer_takes(takes_man, orig_de)
        print("TS_GRAVACAO " + json.dumps(_res_ts), flush=True)
    except Exception:
        pass
    lixo_man = []
    for l in lixo:
        cid = _cid(l["src"], l["in"])
        mov, feats = take_meta.mov_de_serie(serie_de(l["src"]), l["in"], l["out"], fron[l["src"]]["dur"])
        mtype, mconf = take_meta.motion_do_coalescer(fron[l["src"]].get("coalescer_mov"), l["in"], l["out"])
        tg = tag_cid(cid, origem[l["src"]], l["in"], l["out"]) if tem_visao else None
        rec = {"fonteId": l["src"], "src": l["src"], "in": l["in"], "out": l["out"],   # compat: quem le lixo espera {src,in,out}
               "motivo": take_meta.motivo_lixo(feats, blur_thr, min_take),
               "mov": mov, "mov_tags": take_meta.derivar_mov_tags(feats, mtype),
               "motion_type": mtype, "motion_conf": mconf,
               "proxy": proxy_de.get(l["src"]),
               "sprite": sprite_do(cid, origem[l["src"]], l["in"], l["out"])}
        rec.update(_campos_visao(tg))
        lixo_man.append(rec)
        if emitir_takes:
            print("TAKE " + json.dumps({"fonteId": l["src"], "src": l["src"], "orig": orig_de[l["src"]], "in": l["in"], "out": l["out"],
                                        "mediaInTicks": _ppro_ticks_do_xml(l["in"], D.SEQ["fps"]),
                                        "mediaOutTicks": _ppro_ticks_do_xml(l["out"], D.SEQ["fps"]),
                                        "pilha": "lixo", "motivo": rec["motivo"]}), flush=True)
        pilhas["lixo"].append({"orig": orig_de[l["src"]], "in": l["in"], "out": l["out"]})
        feito_ent += 1
        _p(feito_ent, total_ent, "montando entrega")

    _p(total_ent, total_ent, "montando entrega")
    _p(0, 1, "gravando resultado")
    # Uma vez por arquivo ORIGINAL, inclusive se ele não rendeu take nesta rodada.
    originais_unicos = sorted(set(orig_de.values()))
    overrides_crus = manifest.get("orientacaoOverrides") or manifest.get("orientacao_overrides") or {}
    overrides = {}
    if isinstance(overrides_crus, dict):
        for chave, valor in overrides_crus.items():
            overrides[orig_de.get(chave, chave)] = valor
    orientacoes = D._orientacoes(originais_unicos, overrides=overrides)
    resolucoes = D._resolucoes(originais_unicos, orientacoes=orientacoes)
    mapa_ac = ACV.ler_mapa(pasta)
    prefixo = _prefixo_saida(saida_prefixo, acervo_nome, mapa_ac, pasta)
    dados_man = {"sequencia": dict(D.SEQ),
                 "originais_dir": os.path.dirname(fontes[0]["original"]) if fontes else "",
                 "originais": orig_de, "proxies": proxy_de, "resolucoes": resolucoes,
                 "orientacoes": orientacoes,
                 "takes": takes_man, "lixo": lixo_man}
    marcar_origem_dos_takes(dados_man, manifest)
    _carimbar_perfil_decupagem(dados_man, perfil_decupagem, orig_de.keys())
    if acervo_nome:
        dados_man["acervo_nome"] = acervo_nome
    _metadados_manifesto_selecao(dados_man, entrada_selecao, manifest.get("clipes"))
    somar = bool(acervo_nome and acervo_modo == "somar")
    # `fundiu` decide o aviso ao painel e é medido ANTES da gravação: depois dela
    # o manifesto existe sempre, e ACERVO_SOMADO passaria a sair também na
    # primeira decupagem de um acervo — protocolo do painel não pode mudar.
    fundiu = somar and os.path.exists(os.path.join(pasta, prefixo + "_manifest.json"))
    # o XML sai do manifesto que vai pro disco — o fundido, no modo somar. Aborta
    # ANTES de gravar qualquer coisa: melhor não somar do que corromper/substituir
    # o acervo. Mesmo canal do abort de decupagem duplicada (ABORT + exit 3).
    try:
        man_path, xml_path, dados_man, _pulados = _gravar_entrega(
            pasta, prefixo, dados_man, ordem, somar=somar)
    except ErroDeAcervo as e:
        print("ABORT " + str(e), flush=True)
        sys.exit(3)
    if fundiu:
        print("ACERVO_SOMADO " + json.dumps({"nome": acervo_nome,
                                             "pulados": len(_pulados),
                                             "takes": len(dados_man.get("takes") or [])}),
              flush=True)
    if acervo_nome and saida_prefixo == "DECUPADO_OURO":
        _registrar_acervo_entrega(pasta, acervo_nome, man_path, registrar_sem_ativar)
    else:
        # decupagem oficial carimba "movimento"; a seleção do Modo Livre usa um campo
        # próprio pra NÃO clobberar o ponteiro de movimento da decupagem da bin.
        campo_mem = "movimento" if saida_prefixo == "DECUPADO_OURO" else "livre_selecao"
        _registrar_memoria(pasta, campo_mem, man_path,   # memoria unica do painel DECUPA.VIDEO
                           {"id": manifest.get("projeto_id", ""),
                            "donoNome": manifest.get("projeto_nome", "")})

    # v4: os sprites de TAKES ficam PERMANENTES (asset do navegador); so o ritmo some.
    if not manter_sprites:
        shutil.rmtree(os.path.join(spd, "ritmo"), ignore_errors=True)
    sprites_mb = _dir_mb(os.path.join(spd, "takes"))
    _p(1, 1, "gravando resultado")
    _log({"fase": "entrega", "dt_ms": int((time.time() - _t_fase) * 1000),
          "escolhidos": len(escolhidos), "lixo": len(lixo)})
    resumo = {k: {"takes": len(pilhas[k]),
                  "min": round(sum(i["out"] - i["in"] for i in pilhas[k]) / 60, 1)}
              for k in D.ORDEM_TRACKS}
    resumo["sprites_takes_mb"] = sprites_mb   # v4: tamanho em disco dos sprites permanentes
    print("RESUMO " + json.dumps(resumo), flush=True)
    print("XML " + xml_path, flush=True)
    return xml_path


def _k(c):
    return (c["src"], round(c["in"], 1))


def _top_disjunto(cand, orc_s):
    ordem = sorted(cand, key=lambda c: -c["score"])
    ocup = defaultdict(list)
    out, ac = [], 0.0
    for c in ordem:
        seg = (c["in"], c["out"])
        if any(D._ov(seg, e) > 0.15 for e in ocup[c["src"]]):
            continue
        if ac + (c["out"] - c["in"]) > orc_s:
            continue
        ocup[c["src"]].append(seg)
        out.append(c)
        ac += c["out"] - c["in"]
    return out


def _agrupar(tags_por_cand, fontes_ordem):
    """grupo = cena_uid (Onda 2.3): chave primaria `cena` da visao v2; fallback
    local+tema+sujeito (Jaccard sem stopwords) pra tags antigas. Logica unica em
    visao/cena_uid.py — mesma dos manifests e do CLI (decupar_ouro)."""
    pseudo = []
    for cid, tg in tags_por_cand.items():
        tg = tg or {}
        src, tin = cid.rsplit("@", 1)
        pseudo.append({"src": src, "in": float(tin), "cena": tg.get("cena"),
                       "local": tg.get("local"), "tema": tg.get("tema"),
                       "sujeito": tg.get("sujeito"), "_cid": cid})
    atribuir_cena_uid(pseudo)
    return {p["_cid"]: p["cena_uid"] for p in pseudo}


def _compressao_alvo(perfil):
    """Onda 1.4: compressao bruto:ouro do styleDNA por modo (institucional 2,7:1 —
    medida no gabarito 105_PANA; pilula 6,0:1 — aftermovie fortemente subtrativo).
    Fallback conservador = 2.7 (equivale aos antigos 37%% cravados)."""
    try:
        p = os.path.join(RAIZ, "brain", "editar", "styledna_default.json")
        c = float(json.load(open(p, encoding="utf-8"))[perfil]["compressao_alvo"])
        if c > 0:
            return c
    except (OSError, KeyError, TypeError, ValueError):
        pass
    return 2.7


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("manifest")
    ap.add_argument("pasta")
    ap.add_argument("--estimar", action="store_true")
    ap.add_argument("--orc-ouro-min", type=float, default=0.0,
                    help="0 = auto (bruto / compressao_alvo do modo)")
    ap.add_argument("--perfil-orcamento", choices=("institucional", "pilula"),
                    default="institucional",
                    help="modo do styleDNA que define a compressao do orcamento auto")
    ap.add_argument("--ordem", choices=("cronologica", "tema"), default="cronologica")
    ap.add_argument("--manter-sprites", type=int, default=0)
    ap.add_argument("--emitir-takes", action="store_true",
                    help="imprime TAKE {json} por take (streaming pro Modo Livre)")
    ap.add_argument("--saida-prefixo", default="DECUPADO_OURO",
                    help="prefixo do xml/manifest; != DECUPADO_OURO grava no campo livre_selecao")
    ap.add_argument("--acervo", default="",
                    help="nome do acervo (conjunto nomeado de takes); vazio = comportamento antigo")
    ap.add_argument("--acervo-modo", choices=("refazer", "somar"), default="refazer",
                    help="nome ja existente: refazer do zero ou somar ao que ja tem")
    ap.add_argument("--entrada-selecao", action="store_true",
                    help="carimba o manifesto como selecao da timeline")
    ap.add_argument("--registrar-sem-ativar", action="store_true",
                    help="registra o acervo nomeado sem trocar o acervo ativo")
    ap.add_argument("--somente-analise", action="store_true",
                    help="aquece os caches por fonte sem escolher ouro nem gerar XML")
    ap.add_argument("--perfil-decupagem", default="",
                    help="JSON de deltas versionados do projeto (F13a)")
    ap.add_argument("--permitir-original-perfil", action="store_true",
                    help="confirma o gate para recalibrar fonte sem proxy")
    args = ap.parse_args()

    if args.registrar_sem_ativar and not args.acervo:
        ap.error("--registrar-sem-ativar exige --acervo com um nome")
    if args.entrada_selecao and not args.acervo:
        ap.error("--entrada-selecao exige --acervo com um nome")
    if args.entrada_selecao and not args.registrar_sem_ativar:
        ap.error("--entrada-selecao exige --registrar-sem-ativar")

    manifest = json.load(open(args.manifest, encoding="utf-8"))
    if args.estimar:
        print("ESTIMATIVA " + json.dumps(estimar(manifest)), flush=True)
        return
    os.makedirs(args.pasta, exist_ok=True)
    orc = args.orc_ouro_min
    if orc <= 0 and not args.somente_analise:
        est = estimar(manifest)
        comp = _compressao_alvo(args.perfil_orcamento)   # Onda 1.4: por modo
        orc = max(1.0, est["minutos"] / comp)
        print(f"ORCAMENTO auto: {orc:.1f} min de ouro "
              f"({args.perfil_orcamento} {comp:.1f}:1)", flush=True)
    try:
        rodar(args.manifest, args.pasta, orc, args.ordem, bool(args.manter_sprites),
              emitir_takes=bool(args.emitir_takes), saida_prefixo=args.saida_prefixo,
              somente_analise=bool(args.somente_analise),
              acervo_nome=args.acervo, acervo_modo=args.acervo_modo,
              entrada_selecao=bool(args.entrada_selecao),
              registrar_sem_ativar=bool(args.registrar_sem_ativar),
              perfil_decupagem=args.perfil_decupagem or None,
              permitir_originais_perfil=bool(args.permitir_original_perfil))
    except ErroPerfilDecupagem as exc:
        print("ABORT " + str(exc), flush=True)
        raise SystemExit(3) from exc


if __name__ == "__main__":
    main()
