# -*- coding: utf-8 -*-
"""Diretor IA da aba Editar (DECUPA.VIDEO) — monta RASCUNHOS de edição.

Dois motores, uma grade:
  • DETERMINÍSTICO (regras medidas em eventos reais): corte no beat da camada, durações em
    beats por seção (pre_drop/drop/fade do styleDNA), corte centrado no take
    (source_mid) ou no pico, anti-repetição de fonte, rajada nos fills, arco por
    seção, respiro na fronteira entre camadas.
  • GENERATIVO (--generativo 1): o DeepSeek V4 Flash (OpenRouter) PLANEJA a
    narrativa (ordem temática, arco, lettering, ritmo por bloco) e o motor
    determinístico EXECUTA na grade. O LLM NUNCA emite timecode — só ordena/roteia.

Modos: `batida` (aftermovie na música) e `institucional` (fala ouro = esqueleto,
B-roll por cima/na batida, fecho com a última fala).

Batch (--opcoes 3): A=cronológico/calmo · B=temático/padrão · C=emocional/intenso,
cada um com seed fixa + estilo do styleDNA (+ plano generativo se ligado).

Contrato de saída: `RASCUNHO_A.xml` (e _B/_C), 1 linha `XML <path>` por arquivo e
no fim uma linha `RESUMO {json}` com o rótulo do que variou em cada opção.

Uso:
  py -3.12 brain/editar/diretor.py <vibe_projeto.json> <pasta_saida>
     --modo batida|institucional --fonte memoria|selecao [--timeline timeline.json]
     --multibpm regiao|musica:<idCamada> --opcoes 1|3
     [--estilo calmo|padrao|intenso] [--generativo 0|1]
     [--motor-criativo 0|1 --receita-criativa styledna.json] [--smoke-llm]
"""
import argparse
import json
import math
import ntpath
import os
import sys
import urllib.error
import urllib.request

_RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if _RAIZ not in sys.path:
    sys.path.insert(0, _RAIZ)

from brain import acervos as ACV  # noqa: E402
from brain import acervo_derivado as ACERVO_DERIVADO  # noqa: E402
from brain import acervo_selecao as ACERVO_SELECAO  # noqa: E402
from brain.assunto_imagem import _frame as _frame_assunto  # noqa: E402
from brain import formatos as FMT  # noqa: E402
from brain import xml_acervo as ORIENTACAO  # noqa: E402
from brain.editar import montador as M  # noqa: E402
from brain.editar import blocos_evento as BE  # noqa: E402
from brain.editar import trilha_timeline as TL  # noqa: E402
from brain.editar import fala_camada as FC  # noqa: E402
from brain.editar import fala_montagem as FM  # noqa: E402
from brain.util.custos import registrar as registrar_custo  # noqa: E402
from brain.diretor_criativo import tempo_gravacao as TG  # noqa: E402
try:  # o legado continua inicializando mesmo se o pacote opt-in nao estiver instalado
    from brain.editar import diretor_criativo_adapter as DC  # noqa: E402
    _DC_IMPORT_ERROR = None
except Exception as _dc_import_exc:  # pragma: no cover - exercido em instalacao parcial
    DC = None
    _DC_IMPORT_ERROR = _dc_import_exc

API_URL = "https://openrouter.ai/api/v1/chat/completions"
MODELO_DIRETOR = "deepseek/deepseek-v4-flash"

# perfis de cada opção do batch (o que varia em cada eixo)
OPCOES = {
    "A": {"estilo": "calmo", "seed": 101, "estrategia": "cronologica",
          "rotulo": "cronológico/calmo"},
    "B": {"estilo": "padrao", "seed": 202, "estrategia": "tematica",
          "rotulo": "temático/padrão"},
    "C": {"estilo": "intenso", "seed": 303, "estrategia": "emocional",
          "rotulo": "emocional/intenso"},
}
_ESTRAT_POR_ESTILO = {"calmo": "cronologica", "padrao": "tematica",
                      "intenso": "emocional"}


# ---------------------------------------------------------------------------
# Memória e pools
# ---------------------------------------------------------------------------
def carregar_vibe(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def escolher_camadas(vibe, multibpm, ativas=None):
    """Retorna a lista de camadas ativas conforme --multibpm.

    `musica:<id>` = 1 camada (a música inteira). `regiao` = todas, ladrilhadas
    por posição (cada uma da sua 1ª batida até a próxima).

    `ativas` (--camadas do painel) = ids das grades da SEQUÊNCIA que está sendo
    montada. Sem esse filtro, o modo "regiao" ladrilhava as grades de TODAS as
    sequências do projeto — origem do plano impossível "81 cortes para 28
    espaços" (e do 23→68). Painel e cérebro passam a olhar as mesmas grades."""
    cams = vibe.get("camadas") or []
    if not cams:
        raise SystemExit("ERRO vibe_projeto sem camadas")
    if ativas:
        permitidas = {str(a) for a in ativas if str(a)}
        cams = [c for c in cams if str(c.get("id")) in permitidas]
        if not cams:
            raise SystemExit(
                "ERRO as grades desta montagem sumiram da memória do projeto. "
                "Reabra a Grade na batida (ou releia os markers) e gere a ideia de novo.")
    if multibpm and multibpm.startswith("musica:"):
        cid = multibpm.split(":", 1)[1]
        for c in cams:
            if str(c.get("id")) == cid:
                return [c]
        print(f"AVISO camada '{cid}' não achada — usando a primeira", flush=True)
        return [cams[0]]
    if multibpm == "regiao":
        return sorted(cams, key=lambda c: float(c.get("primeiraBatida") or 0))
    if len(cams) > 1:
        print(f"AVISO existem {len(cams)} grades neste projeto — montando só a "
              f"primeira. Use --multibpm regiao para todas, ou "
              f"musica:<id> para escolher.", flush=True)
    return [cams[0]]


def carregar_trilha(vibe, base_dir):
    """Trilha VIRTUAL lida da timeline pelo painel (`trilha_timeline.py`).

    A memória guarda só o ponteiro (`trilha.path`) — a curva é grande demais pra
    viver dentro do vibe_projeto.json. Nada aqui é obrigatório: se o arquivo
    sumiu, mudou de formato ou está em outras coordenadas, a montagem segue sem
    ele (com AVISO). Trilha nunca pode ser motivo pra não montar."""
    ref = vibe.get("trilha")
    if not isinstance(ref, dict):
        return None
    caminho = str(ref.get("path") or "")
    if not caminho:
        return None
    if not os.path.isabs(caminho):
        caminho = os.path.join(base_dir, caminho)
    if not os.path.exists(caminho):
        print("AVISO a leitura da trilha não está mais no disco; "
              "montando sem ela", flush=True)
        return None
    try:
        with open(caminho, encoding="utf-8-sig") as f:
            trilha = json.load(f)
    except (OSError, ValueError) as e:
        print(f"AVISO não consegui ler a trilha ({type(e).__name__}); "
              "montando sem ela", flush=True)
        return None
    if not isinstance(trilha, dict) or trilha.get("coords") != "timeline":
        print("AVISO a leitura da trilha está em outro formato; "
              "montando sem ela", flush=True)
        return None
    return trilha


def _join_orig(orig_dir, src, ext=None):
    """Fallback do manifesto legado (sem o dicionário `originais`): a extensão é
    PROCURADA no disco, não chutada. Com `.MOV` fixo, material .MP4/.MXF entrava
    offline no Premiere. `ext` explícito ainda força uma extensão."""
    base = (orig_dir or "").replace("\\", "/").rstrip("/")
    nome = f"{src}{ext}" if ext else FMT.nome_original(base, src)
    return f"{base}/{nome}" if base else nome


def _nome(src, extra):
    """Nome ASCII curto do clipe: <fonte>_<assunto/slug>."""
    slug = "".join(ch for ch in str(extra or "").replace(" ", "-") if ord(ch) < 128)
    slug = slug.strip("-")[:24]
    return f"{src}_{slug}" if slug else src


_TIER = {"ouro": 0, "variacao": 1, "duvida": 2, "descartado": 3}
# WP5f (F1/F3): as pilhas que o painel pode pedir e as três ordens do Diretor.
PILHAS_VALIDAS = ("ouro", "variacao", "duvida", "descartado")
PILHAS_TRIO = ("ouro", "variacao", "duvida")
ORDENS_VALIDAS = ("ia", "cronologica", "minha")


def _enriquecer_hora_gravacao(man):
    """Carimba `timestamp_gravacao` (creation_time do ORIGINAL) nos takes do manifest
    EM MEMÓRIA — liga o modo cronológico mesmo em manifests antigos, sem re-decupar.
    Lê do original (`man["originais"]`), nunca do proxy. Fail-soft: sem ffprobe/sem
    tag, os takes seguem sem hora e o cronológico degrada honesto (ordem por nome)."""
    try:
        res = TG.enriquecer_takes(man.get("takes") or [], man.get("originais"))
        if res.get("com_hora"):
            print("TS_GRAVACAO " + json.dumps(res), flush=True)
    except Exception:
        pass


def _norm_orig(path):
    return str(path or "").replace("\\", "/").casefold()


def _canon_path(p):
    return str(p or "").replace("\\", "/").lower()


def _excluir_takes_usados(pool, usados):
    """Remove do pool takes que SOBREPÕEM trechos já usados noutras regiões.

    Regra do estoque único do motor unificado: take não repete entre regiões."""
    def sobrepoe(t):
        for u in usados or []:
            if _canon_path(u.get("orig")) != _canon_path(t.get("orig")):
                continue
            if (float(t["in"]) < float(u["out"]) - 1e-6 and
                    float(u["in"]) < float(t["out"]) - 1e-6):
                return True
        return False
    return [t for t in pool if not sobrepoe(t)]


def _valor_por_original(mapa, original):
    if not isinstance(mapa, dict):
        return None
    if original in mapa:
        return mapa[original]
    chave = _norm_orig(original)
    for caminho, valor in mapa.items():
        if _norm_orig(caminho) == chave:
            return valor
    return None


def _orientacao_do_manifesto(man, original):
    meta = _valor_por_original(man.get("orientacoes"), original)
    if isinstance(meta, dict) and isinstance(meta.get("exibida"), (list, tuple)):
        return dict(meta)
    wh = _valor_por_original(man.get("resolucoes"), original)
    if isinstance(wh, (list, tuple)) and len(wh) >= 2:
        return ORIENTACAO._orientacao_dimensoes(
            wh[0], wh[1], "legacy_dimensions", True)
    return None


def _enriquecer_orientacoes(man):
    """Completa manifests antigos em memória, uma consulta por original.

    O cache novo (`orientacoes`) sempre ganha. Manifesto antigo tenta ffprobe no
    original e, se a mídia estiver fora do ar, degrada para `resolucoes` deixando
    essa proveniência explícita. Nada lê proxy e nada regrava o manifesto aqui.
    """
    originais = man.get("originais") or {}
    caminhos = sorted(set(str(p) for p in originais.values() if p))
    # `resolucoes` legado pode conter eixo cru (pré-F3); só `orientacoes` prova
    # que o original já passou pelo resolver canônico.
    faltando = [p for p in caminhos
                if not isinstance(_valor_por_original(man.get("orientacoes"), p), dict)]
    overrides_crus = man.get("orientacaoOverrides") or man.get("orientacao_overrides") or {}
    overrides = {}
    if isinstance(overrides_crus, dict):
        for chave, valor in overrides_crus.items():
            overrides[originais.get(chave, chave)] = valor
    novas = ORIENTACAO._orientacoes(faltando, overrides=overrides) if faltando else {}
    mapa = dict(man.get("orientacoes") or {})
    mapa.update(novas)
    for caminho in faltando:
        if _valor_por_original(mapa, caminho) is not None:
            continue
        wh = _valor_por_original(man.get("resolucoes"), caminho)
        if isinstance(wh, (list, tuple)) and len(wh) >= 2:
            mapa[caminho] = ORIENTACAO._orientacao_dimensoes(
                wh[0], wh[1], "legacy_dimensions", True)
    man["orientacoes"] = mapa
    resolucoes = dict(man.get("resolucoes") or {})
    for caminho in caminhos:
        meta = _orientacao_do_manifesto(man, caminho)
        if meta:
            resolucoes[caminho] = list(meta["exibida"])
    man["resolucoes"] = resolucoes
    degradados = [p for p in caminhos
                  if (_orientacao_do_manifesto(man, p) or {}).get("degradado")]
    if degradados:
        nomes = ", ".join(os.path.basename(p) for p in degradados[:3])
        sobra = "..." if len(degradados) > 3 else ""
        print("ORIENTACAO orientação sem metadado em %d arquivo(s) (%s%s); "
              "usei as dimensões do original." %
              (len(degradados), nomes, sobra), flush=True)
    return {"total": len(caminhos), "degradados": len(degradados)}


def _avisar_fps_misto(fps_por_acervo):
    """Acervos de eventos diferentes podem ter cadências diferentes (um evento é
    23,976; há material 59,94 no disco). A sequência de destino é UMA só, então o
    resto entra fora de cadência — o editor precisa saber ANTES, não descobrir no
    playback.

    Tolerância de 0,01: 29.97 e 29.97002997003 são a MESMA taxa escrita com
    precisão diferente, e avisar aí seria alarme falso toda montagem."""
    vistos = []
    for f in fps_por_acervo:
        try:
            f = float(f)
        except (TypeError, ValueError):
            continue
        # isfinite: json.load ACEITA NaN/Infinity literais, e `f <= 0` não os pega
        # (NaN reprova toda comparação, inf é > 0). Dois NaN nunca são "iguais",
        # então cada um virava uma cadência distinta e o editor lia "cadências
        # diferentes (nan e nan)". Cadência não-finita não é cadência.
        if not math.isfinite(f) or f <= 0:
            continue
        if not any(abs(f - v) < 0.01 for v in vistos):
            vistos.append(f)
    if len(vistos) < 2:
        return False
    txt = " e ".join(("%.3f" % v).rstrip("0").rstrip(".").replace(".", ",") for v in vistos)
    print("AVISO Os acervos escolhidos têm cadências diferentes (" + txt +
          " quadros por segundo). Vou montar tudo na cadência do primeiro; o resto "
          "pode ficar com movimento levemente diferente do original.", flush=True)
    return True


def _pool_de_acervos(caminhos, nomes=None, pilhas=PILHAS_TRIO):
    """Um ou vários manifestos de movimento -> pool único, resoluções mescladas e
    as sequências encontradas. Com um caminho só, é IDÊNTICO ao caminho de hoje.

    A identidade do take é o `orig` RESOLVIDO (o `pool_movimento` monta lendo o
    dicionário `originais`), então dois eventos com arquivos de mesmo nome
    convivem sem se fundir."""
    pool, res, seqs = [], {}, []
    fps_vistos = []
    vistos = set()
    nomes = list(nomes or [])
    for indice_caminho, p in enumerate(caminhos):
        if not p or not os.path.exists(p):
            continue
        # mesmo manifesto referenciado 2x (dois NOMES de acervo apontando pro
        # mesmo arquivo — o que migrar+registrar produzem com facilidade) contaria
        # cada take DUAS vezes no pool: o mesmo clipe escolhido de novo como se
        # fosse material distinto. Um arquivo entra uma vez. (Rede a mais além do
        # dedup de `montar_elenco`, que é por identidade de take lá na frente.)
        chave = os.path.normcase(os.path.abspath(p))
        if chave in vistos:
            continue
        vistos.add(chave)
        man = json.load(open(p, encoding="utf-8"))
        man = ACERVO_DERIVADO.materializar(man, p)
        _enriquecer_orientacoes(man)
        _enriquecer_hora_gravacao(man)   # carimba a hora de gravação lendo o ORIGINAL
        # camadas de qualidade: ouro manda; variação/dúvida = cauda de reserva.
        # WP5f: quais pilhas entram é do chamador (o painel pede «só ouro»).
        parte, pres = pool_movimento(man, pilhas=tuple(pilhas or PILHAS_TRIO))
        if indice_caminho < len(nomes) and nomes[indice_caminho]:
            for take in parte:
                take["_evento"] = str(nomes[indice_caminho])
        pool.extend(parte)
        res.update(pres)
        # isinstance, e não só `or {}`: manifesto legado/torto com `sequencia` que
        # não é dict passava batido por aqui antes: ler o fps não pode ser o que
        # derruba uma montagem que funcionava.
        seq = man.get("sequencia")
        if isinstance(seq, dict) and seq.get("fps"):
            fps_vistos.append(seq.get("fps"))
        if man.get("sequencia") and not seqs:
            seqs.append(man.get("sequencia"))   # a sequência de destino é uma só
    _avisar_fps_misto(fps_vistos)
    return pool, res, seqs


def _resolver_acervos_nomeados(nomes, mapa, pasta):
    """Mantém nome e caminho juntos quando um manifesto do meio desaparece."""
    pares = []
    for nome in nomes or []:
        resolvidos = ACV.resolver([nome], mapa, pasta)
        if resolvidos:
            pares.append((nome, resolvidos[0]))
    return [caminho for _, caminho in pares], [nome for nome, _ in pares]


def _filtrar_blocos_com_material(ordem, pool):
    presentes = {BE.evento_do_take(take) for take in pool or []}
    presentes.discard("")
    return ([nome for nome in ordem or [] if nome in presentes],
            [nome for nome in ordem or [] if nome not in presentes])


def subtipo_visual(take, original=None):
    """Subtipo editorial conservador do take.

    O manifesto novo pode trazer ``subtipo=drone`` pela visao. Para acervos ja
    existentes, aproveita somente pastas explicitamente aereas; ``local=externo``
    sozinho nunca basta, porque fachada e chegada em camera terrestre tambem sao
    externas.
    """
    take = take if isinstance(take, dict) else {}
    explicito = str(take.get("subtipo") or take.get("captacao") or "").strip().lower()
    if explicito in ("drone", "aereo", "aéreo", "aerea", "aérea"):
        return "drone"
    caminhos = [original, take.get("orig"), take.get("origAbs")]
    for caminho in caminhos:
        normalizado = str(caminho or "").replace("\\", "/").lower()
        partes = [p for p in normalizado.split("/") if p]
        if any(p in ("drone", "drones", "aereo", "aéreo", "aerea", "aérea",
                     "aereos", "aéreos", "aereas", "aéreas") for p in partes[:-1]):
            return "drone"
    return None


def limite_drone(dur_total_s):
    """Orcamento declarado: 2 no video comum; nunca mais de 3 no video longo."""
    return 2 if float(dur_total_s or 0.0) <= 90.0 else 3


def pool_movimento(man, pilhas=("ouro",)):
    """Takes do manifest de movimento (B-roll) -> lista de takes p/ o motor.

    Carrega `tema`/`framing`/`balde` (tags de visão) além de `sujeito` — a Fase 1
    usa tema+sujeito pra cena/não-adjacência e a narrativa usa framing/balde.
    `tier` = 0 ouro / 1 variação / 2 dúvida (camada de qualidade; a escassez desce
    da cauda inferior sem repetir)."""
    orig_dir = man.get("originais_dir", "")
    # o `orig` vira <pathurl> do <file> no XMEML (montador._Arquivos.el), então tem
    # que ser o caminho REAL. O dicionário `originais` é a verdade; o _join_orig só
    # sobra de fallback pra manifesto legado que não tem esse campo (ele chuta a
    # extensão ".MOV" e a pasta única, o que deixava mídia offline em material .MP4
    # e em take vindo de outra pasta). Mesma regra que o pool_fala já usava.
    origs = man.get("originais") or {}
    proxies = man.get("proxies") or {}
    sequencia = man.get("sequencia") if isinstance(man.get("sequencia"), dict) else {}
    fps = float(sequencia.get("fps") or 30)
    indice_assuntos = {}
    assuntos = ((man.get("anotacoes") or {}).get("assuntos_nomeados") or {})
    for assunto_id, assunto in assuntos.items():
        for ocorrencia in (assunto or {}).get("ocorrencias") or []:
            if ocorrencia.get("decisao") != "aprovado":
                continue
            chave = (str(ocorrencia.get("orig", "")).replace("\\", "/").casefold(),
                     int(ocorrencia.get("inFrame", -1)))
            item = indice_assuntos.setdefault(chave, {})
            item[assunto_id] = {
                "janelas": list(ocorrencia.get("janelasVisiveis") or []),
                # Ausente = ocorrência antiga, gravada na cadência da sequência.
                "fps": ocorrencia.get("janelasFps"),
            }
    res = {k: v for k, v in (man.get("resolucoes") or {}).items()}
    out = []
    # WP5f (F3): a pilha «descartado» é a lista `lixo` do manifesto — só entra
    # quando pedida de propósito (o trio de sempre não a enxerga).
    candidatos = [(t, t.get("pilha")) for t in man.get("takes", [])]
    if pilhas and "descartado" in pilhas:
        candidatos += [(t, "descartado") for t in (man.get("lixo") or [])
                       if isinstance(t, dict) and t.get("src")]
    for t, pilha_take in candidatos:
        if pilhas and pilha_take not in pilhas:
            continue
        src = t["src"]
        original = origs.get(src) or _join_orig(orig_dir, src)
        # Fala pode estar embutida no próprio acervo ou ter sido analisada por
        # Movimento no período legado. Em ambos os casos continua sendo Fala e
        # não entra no elenco de imagem do Diretor/montagem na batida.
        if ACERVO_SELECAO.take_e_fala(man, t, original):
            continue
        try:
            fps_take = float(t.get("fps_origem") if t.get("fps_origem") is not None
                             else (t.get("fps") if t.get("fps") is not None else fps))
        except (TypeError, ValueError):
            fps_take = fps
        if not math.isfinite(fps_take) or fps_take <= 0:
            fps_take = fps
        encontrados = indice_assuntos.get(
            (str(original).replace("\\", "/").casefold(),
             _frame_assunto(t["in"], fps)), {})
        do_take = {}
        for assunto_id, dado_janelas in encontrados.items():
            try:
                fps_janelas = float(dado_janelas.get("fps") or fps)
            except (TypeError, ValueError):
                fps_janelas = fps
            if not math.isfinite(fps_janelas) or fps_janelas <= 0:
                fps_janelas = fps
            convertidas = []
            for janela in dado_janelas.get("janelas") or []:
                try:
                    convertidas.append({
                        "inFrame": _frame_assunto(
                            float(janela["inFrame"]) / fps_janelas, fps_take),
                        "outFrame": _frame_assunto(
                            float(janela["outFrame"]) / fps_janelas, fps_take),
                    })
                except (KeyError, TypeError, ValueError):
                    continue
            do_take[assunto_id] = convertidas
        mov_features = t.get("mov") if isinstance(t.get("mov"), dict) else {}
        out.append({
            "src": src, "in": float(t["in"]), "out": float(t["out"]),
            "score": float(t.get("score", 0.0) or 0.0),
            "orig": original,
            "proxy": t.get("proxy") or proxies.get(src),
            "orientacao": _orientacao_do_manifesto(man, original),
            "assunto_ids": list(do_take), "assunto_janelas": do_take,
            "grupo": t.get("grupo"), "local": t.get("local"),
            "sujeito": t.get("sujeito"), "peak_frac": t.get("peak_frac"),
            "tema": t.get("tema"), "framing": t.get("framing"),
            "balde": t.get("balde"), "subtipo": subtipo_visual(t, original),
            # sinais aditivos consumidos pelo motor criativo; o legado ignora.
            "fps_origem": fps_take,
            "mag_media": t.get("mag_media") if t.get("mag_media") is not None
                         else mov_features.get("mag_media"),
            "direcao": t.get("direcao"),
            "movimento": t.get("movimento") or t.get("motion_type") or t.get("camera"),
            "mov_intensidade": t.get("mov_intensidade"),
            "enq": t.get("enq") or t.get("enquadramento") or t.get("framing"),
            "conteudo": t.get("conteudo") or t.get("tema") or t.get("sujeito"),
            "ocupacao": t.get("ocupacao"),
            "pos_sujeito": t.get("pos_sujeito"),
            "gente": t.get("gente"),
            # hora de gravação (creation_time do ORIGINAL) -> modo cronológico
            "timestamp_gravacao": t.get("timestamp_gravacao"),
            "ts_origem": t.get("ts_origem"),
            # visao v2 (Onda 2.3): identidade de cena + qualidade de foco + camera
            "cena_uid": t.get("cena_uid"), "foco": t.get("foco"),
            "camera": t.get("camera"),
            "pilha": pilha_take, "tier": _TIER.get(pilha_take, 0),
            "fps_seq": fps,          # WP5f: casa refs v2 (inFrame) sem reler o manifesto
            "nome": _nome(src, t.get("sujeito")),
        })
    return out, res


def adaptar_pool_assuntos(pool, escolhas, dur_total_s):
    """Aplica somente/priorizar sem criar outra seleção de takes."""
    if not escolhas:
        return list(pool), []
    conhecidos = {uid for take in pool for uid in (take.get("assunto_ids") or [])}
    vistos, somente, priorizar = set(), set(), set()
    avisos, faltam_priorizar = [], 0
    for escolha in escolhas:
        if not isinstance(escolha, dict) or set(escolha) != {"id", "uso"}:
            raise ValueError("escolha de assunto inválida")
        uid, uso = escolha["id"], escolha["uso"]
        if uid in vistos or uso not in ("somente", "priorizar"):
            raise ValueError("assunto repetido ou uso inválido")
        vistos.add(uid)
        if uid not in conhecidos:
            # Assunto aprovado mas sem take no pool atual (ex.: só em 'descartado',
            # que fica fora do pool ouro/variacao/duvida — spec §4.4). 'priorizar'
            # completa com o resto e avisa (spec §9); 'somente' só falha se zerar
            # o pool (verificado abaixo).
            if uso == "priorizar":
                faltam_priorizar += 1
            else:
                somente.add(uid)
            continue
        (somente if uso == "somente" else priorizar).add(uid)
    saida = [dict(take) for take in pool
             if not somente or somente.intersection(take.get("assunto_ids") or [])]
    if somente and not saida:
        raise ValueError("assunto 'somente' não tem takes no pool")
    selecionados = somente | priorizar
    for take in saida:
        janelas = []
        for uid in selecionados.intersection(take.get("assunto_ids") or []):
            janelas.extend((take.get("assunto_janelas") or {}).get(uid) or [])
        if janelas:
            take["janelasVisiveis"] = janelas
        if priorizar.intersection(take.get("assunto_ids") or []):
            take["_assunto_priorizado"] = True
    if faltam_priorizar:
        avisos.append("Alguns assuntos priorizados não têm takes no pool atual "
                      "(ex.: só em descartado); completei com o restante do acervo.")
    if priorizar:
        frente = [t for t in saida if priorizar.intersection(t.get("assunto_ids") or [])]
        resto = [t for t in saida if not priorizar.intersection(t.get("assunto_ids") or [])]
        saida = frente + resto
        disponivel = sum(max(0.0, float(t["out"]) - float(t["in"])) for t in frente)
        alvo = max(0.0, float(dur_total_s or 0))
        if disponivel + 1e-6 < alvo:
            numeros = (("%.1f" % disponivel).replace(".", ","),
                       ("%.1f" % alvo).replace(".", ","))
            avisos.append("O assunto priorizado tem %s s para %s s pedidos; "
                          "completei com o restante do acervo." % numeros)
    return saida, avisos


def pool_fala(man, pilhas=("ouro",)):
    """Takes ouro do manifest de fala (esqueleto do institucional), ordem cronológica."""
    origs = man.get("originais") or {}
    proxies = man.get("proxies") or {}
    res = {k: v for k, v in (man.get("resolucoes") or {}).items()}
    out = []
    for t in man.get("takes", []):
        if pilhas and t.get("pilha") not in pilhas:
            continue
        src = t["src"]
        out.append({
            "src": src, "in": float(t["in"]), "out": float(t["out"]),
            "score": float(t.get("score", 0.0) or 0.0),
            "orig": origs.get(src) or src,
            "proxy": t.get("proxy") or proxies.get(src), "grupo": t.get("grupo"),
            "orientacao": _orientacao_do_manifesto(man, origs.get(src) or src),
            "texto": t.get("texto", ""), "nome": _nome(src, t.get("texto")),
        })
    return out, res


def pool_da_selecao(timeline, fontes_fala=None):
    """Fallback: pool = clipes de vídeo SELECIONADOS na timeline ativa."""
    out, res = [], {}
    fontes_fala = {ACERVO_SELECAO.normalizar_fonte(p)
                   for p in (fontes_fala or set()) if p}
    for it in (timeline.get("video") or []):
        if not it.get("selecionado"):
            continue
        path = it.get("path") or ""
        if ACERVO_SELECAO.normalizar_fonte(path) in fontes_fala:
            raise ValueError(
                "A seleção tem Fala. Use Montar ▸ Fala para colocar esse trecho; "
                "deixe apenas clipes de imagem selecionados para o Diretor.")
        src = path.replace("\\", "/").rsplit("/", 1)[-1].rsplit(".", 1)[0] or "clip"
        ini = float(it.get("inPoint", 0.0))
        dur = float(it.get("end", 0.0)) - float(it.get("start", 0.0))
        out.append({"src": src, "in": ini, "out": ini + max(0.5, dur),
                    "score": 0.0, "orig": path, "grupo": None,
                    "sujeito": "", "peak_frac": None, "nome": src})
    orientacoes = ORIENTACAO._orientacoes(sorted({t["orig"] for t in out if t.get("orig")}))
    for take in out:
        take["orientacao"] = _valor_por_original(orientacoes, take.get("orig"))
    res.update(ORIENTACAO._resolucoes(
        [t["orig"] for t in out if t.get("orig")], orientacoes=orientacoes))
    return out, res


def _fontes_fala_do_projeto(vibe, args):
    """Fontes conhecidas como Fala, inclusive após guardar/importar acervo."""
    dec = vibe.get("decupagens") if isinstance(vibe.get("decupagens"), dict) else {}
    acervos = vibe.get("acervos") if isinstance(vibe.get("acervos"), dict) else {}
    base_vibe = str(getattr(args, "vibe", "") or "")
    base = os.path.dirname(os.path.abspath(base_vibe)) if base_vibe else "."
    entradas = [(dec.get("movimento"), False), (dec.get("fala"), True)]
    entradas.extend((caminho, False) for caminho in acervos.values())
    fontes, vistos = set(), set()
    for caminho, manifesto_de_fala in entradas:
        if not isinstance(caminho, str) or not caminho:
            continue
        if not os.path.isabs(caminho):
            caminho = os.path.join(base, caminho)
        identidade = os.path.normcase(os.path.abspath(caminho))
        if identidade in vistos:
            continue
        vistos.add(identidade)
        try:
            with open(caminho, encoding="utf-8") as arquivo:
                manifesto = json.load(arquivo)
        except (OSError, ValueError, TypeError):
            continue
        if manifesto_de_fala and isinstance(manifesto, dict):
            manifesto = dict(manifesto, origem_takes="fala")
        fontes.update(ACERVO_SELECAO.fontes_de_fala(manifesto))
    return fontes


import re as _re
import unicodedata as _ud


def _num_src(src):
    """Número do arquivo (proxy de cronologia): 'P1053930' -> 1053930. Sem
    dígitos -> None (seleção manual/nomes livres não agrupam por vizinhança)."""
    m = _re.search(r"(\d+)", str(src or ""))
    return int(m.group(1)) if m else None


def _ident(t):
    """Identidade do take = caminho REAL do original (`orig`, que o pool_movimento
    resolve pelo dicionário `originais`). O `src` cru é só o nome do arquivo, e
    Sony/Panasonic reiniciam o contador por cartão: o mesmo `P1054193` aparece em
    dois eventos, e deduplicar por ele descartava o material do segundo acervo."""
    return str(t.get("orig") or t.get("src") or "")


def _cartao(t):
    """Pasta do original = o 'cartão'/evento de onde o take veio. O número do
    arquivo só quer dizer "vizinho no tempo" DENTRO dela: entre eventos o contador
    é outro e comparar os dois não significa nada."""
    orig = t.get("orig")
    return os.path.normcase(os.path.dirname(str(orig))) if orig else ""


def _chave_num(t):
    """Número do arquivo pra ordenação; sem dígitos vai pro fim (nome livre)."""
    n = _num_src(t.get("src"))
    return n if n is not None else 1e18


def _norm_txt(s):
    s = _ud.normalize("NFKD", str(s or ""))
    s = "".join(c for c in s if not _ud.combining(c))
    return s.lower().strip()


def _sujeito_parecido(a, b):
    """`sujeito` é texto livre ruidoso: parecido = um contém o outro OU Jaccard
    de tokens >= 0,5. Vazio dos dois lados = parecido (só o tema decide)."""
    na, nb = _norm_txt(a), _norm_txt(b)
    if not na and not nb:
        return True
    if not na or not nb:
        return False
    if na in nb or nb in na:
        return True
    ta, tb = set(na.split()), set(nb.split())
    if not ta or not tb:
        return False
    return len(ta & tb) / float(len(ta | tb)) >= 0.5


def agrupar_cenas(takes, gap_cena=2):
    """Agrupa takes em CENAS.

    Onda 2.3: take com `cena_uid` (identidade da visão v2 / cena_uid.py) agrupa
    DIRETO pelo uid — resolve o sujeito ruidoso ("grupo brindando" vs "grupo
    bebendo") que o Jaccard não fundia. Takes SEM uid (manifest antigo) seguem o
    fallback: arquivos de numeração vizinha (salto <= gap_cena) + mesmo `tema` +
    `sujeito` parecido.

    Retorna lista de cenas; cada cena = lista de takes (ordenados por -score,
    então o [0] é o representante). Parecidos DISTANTES (nº longe) ficam em cenas
    separadas — continuam valendo, só não colam."""
    cenas_uid = {}
    resto = []
    for t in takes:
        uid = t.get("cena_uid")
        if uid:
            cenas_uid.setdefault(uid, []).append(t)
        else:
            resto.append(t)
    com_num = [t for t in resto if _num_src(t.get("src")) is not None
               and t.get("tema")]
    sem_num = [t for t in resto if not (_num_src(t.get("src")) is not None
                                        and t.get("tema"))]
    # ordena por CARTÃO antes do número: a varredura abaixo é linear e vizinha,
    # então dois eventos intercalados fundiriam cenas que nada têm a ver
    com_num.sort(key=lambda t: (_cartao(t), _num_src(t["src"]),
                                -float(t.get("score", 0.0) or 0.0)))
    cenas, atual = [], []
    for t in com_num:
        if not atual:
            atual = [t]
            continue
        u = atual[-1]
        mesmo = (_cartao(t) == _cartao(u)      # numeração vizinha só vale no MESMO cartão
                 and _num_src(t["src"]) - _num_src(u["src"]) <= gap_cena
                 and str(t.get("tema")) == str(u.get("tema"))
                 and _sujeito_parecido(t.get("sujeito"), u.get("sujeito")))
        if mesmo:
            atual.append(t)
        else:
            cenas.append(atual)
            atual = [t]
    if atual:
        cenas.append(atual)
    for t in sem_num:              # cada solitário é a própria cena
        cenas.append([t])
    cenas += [cenas_uid[k] for k in sorted(cenas_uid)]   # determinístico
    for c in cenas:                # representante = maior score
        c.sort(key=lambda t: -float(t.get("score", 0.0) or 0.0))
    return cenas


def _cpm_da_receita(receita):
    """Densidade MÁXIMA da receita criativa (cortes/min) — dimensiona o elenco
    quando o Criativo vai montar. None = usa o CPM do perfil (legado)."""
    if not isinstance(receita, dict):
        return None
    dens = (receita.get("arco") or {}).get("densidade_por_secao_cpm") or {}
    vals = [float(v) for v in dens.values()
            if isinstance(v, (int, float)) and float(v) > 0]
    return max(vals) if vals else None


def montar_elenco(pool, dur_total_s, perfil, alvo_cpm=None):
    """Curadoria: escolhe QUEM entra no vídeo antes de montar.

    1 take por CENA (o de MAIOR score) — cena = arquivos vizinhos do mesmo
    momento (`agrupar_cenas`), então o take de melhor movimento/nota vence e os
    parecidos colados NÃO entram. Quando uma receita criativa explícita exige
    mais cortes do que o número de arquivos/cenas, outros sub-takes OURO
    distintos entram como reserva; o motor continua consumindo cada take uma
    única vez e espaça takes da mesma cena. A camada OURO manda; variação e
    dúvida INÉDITAS viram a cauda final. Corta o elenco no necessário pra
    duração (alvo cortes/min ×1,25 de margem)."""
    if not pool:
        return []
    cpm = float(alvo_cpm or perfil.get("cortes_por_min") or 41.0)
    n = max(8, int(round(dur_total_s / 60.0 * cpm * 1.25)))
    gap = int(perfil.get("gap_cena", 2))

    def _melhor_por_arquivo(takes):           # 1 melhor take por ARQUIVO (piso seguro)
        d = {}
        for t in takes:
            s = _ident(t)                     # caminho REAL, não o nome cru
            chave = (bool(t.get("_assunto_priorizado")),
                     float(t.get("score", 0.0) or 0.0))
            anterior = d.get(s)
            chave_anterior = (bool(anterior and anterior.get("_assunto_priorizado")),
                              float(anterior.get("score", 0.0) or 0.0) if anterior else -1.0)
            if anterior is None or chave > chave_anterior:
                d[s] = t
        return list(d.values())

    ouro = [t for t in pool if int(t.get("tier", 0)) == 0]
    baixo = [t for t in pool if int(t.get("tier", 0)) > 0]
    # 1 por arquivo -> depois funde arquivos vizinhos do mesmo momento em 1 cena
    cenas = agrupar_cenas(_melhor_por_arquivo(ouro), gap_cena=gap)
    reps = [max(c, key=lambda t: (bool(t.get("_assunto_priorizado")),
                                  float(t.get("score", 0.0) or 0.0))) for c in cenas]
    reps.sort(key=lambda t: (not bool(t.get("_assunto_priorizado")),
                             -float(t.get("score", 0.0) or 0.0)))
    # Drone e um SUBTIPO de externo, nao um capitulo inteiro. Mantem os melhores
    # aereos disponiveis, mas preenche o restante do elenco com outras imagens.
    # O filtro vale no pool inteiro (ouro + cauda), entao ambos os motores do
    # Diretor recebem o mesmo teto e nao conseguem voltar a 15 drones em 1 minuto.
    teto_drone = limite_drone(dur_total_s)
    reps_limitados, drones_no_pool = [], 0
    for take in reps:
        if subtipo_visual(take) == "drone":
            if drones_no_pool >= teto_drone:
                continue
            drones_no_pool += 1
        reps_limitados.append(take)
    elenco = reps_limitados[:n]
    # O modo criativo dimensiona o elenco pela densidade da receita. Colapsar
    # sempre para um único take por arquivo torna uma receita rápida
    # matematicamente impossível mesmo quando a decupagem tem vários trechos
    # ouro não sobrepostos do mesmo bruto. Só amplia no opt-in criativo
    # (``alvo_cpm`` explícito); o legado preserva a curadoria histórica.
    if alvo_cpm is not None and len(elenco) < n:
        def _chave_take(take):
            return (_ident(take), float(take.get("in") or 0.0),
                    float(take.get("out") or 0.0))

        usados_takes = {_chave_take(t) for t in elenco}
        extras_ouro = [t for t in ouro if _chave_take(t) not in usados_takes]
        extras_ouro.sort(key=lambda t: (
            not bool(t.get("_assunto_priorizado")),
            -float(t.get("score", 0.0) or 0.0),
            _ident(t), float(t.get("in") or 0.0),
        ))
        drones_no_elenco = sum(subtipo_visual(t) == "drone" for t in elenco)
        for take in extras_ouro:
            if len(elenco) >= n:
                break
            chave_take = _chave_take(take)
            if chave_take in usados_takes:
                continue
            if subtipo_visual(take) == "drone":
                if drones_no_elenco >= teto_drone:
                    continue
                drones_no_elenco += 1
            elenco.append(take)
            usados_takes.add(chave_take)
    # cauda: variação/dúvida INÉDITAS (arquivo E cena não usados), por tier e score.
    # O número é vetado só DENTRO do mesmo cartão — entre eventos ele colide à toa
    # e sumia com o material do segundo acervo.
    usados_src = {_ident(t) for t in elenco}
    usados_num = {(_cartao(t), _num_src(t["src"])) for t in elenco}
    cauda = [t for t in _melhor_por_arquivo(baixo)
             if _ident(t) not in usados_src
             and (_cartao(t), _num_src(t["src"])) not in usados_num]
    cauda.sort(key=lambda t: (int(t.get("tier", 1)), -float(t.get("score", 0.0) or 0.0)))
    drones_no_elenco = sum(subtipo_visual(t) == "drone" for t in elenco)
    cauda_limitada = []
    for take in cauda:
        if subtipo_visual(take) == "drone":
            if drones_no_elenco >= teto_drone:
                continue
            drones_no_elenco += 1
        cauda_limitada.append(take)
    return elenco + cauda_limitada


def montar_elenco_blocos(pool, ordem_eventos, dur_total_s, perfil,
                         alvo_cpm=None):
    """Faz a curadoria dentro de cada evento sem deixar um score alto apagar outro."""
    grupos = BE.agrupar_pool(pool, ordem_eventos)
    if len(grupos) < 2:
        return montar_elenco(pool, dur_total_s, perfil, alvo_cpm=alvo_cpm)
    materiais = [sum(max(0.0, float(t["out"]) - float(t["in"]))
                     for t in takes) for _, takes in grupos]
    total = sum(materiais) or float(len(grupos))
    elenco = []
    for (evento, takes), material in zip(grupos, materiais):
        fatia_s = float(dur_total_s) * (material or 1.0) / total
        elenco.extend(montar_elenco(
            takes, fatia_s, perfil, alvo_cpm=alvo_cpm))
    return elenco


# ordem sensata de temas pros "capítulos" (tour do evento: chega, come, socializa,
# assiste, detalhes) — temas fora da lista caem por último, alfabético
_TEMA_ORDEM = {"ambiente_decoracao": 0, "arquitetura_urbano": 1, "natureza_paisagem": 2,
               "comida_bebida": 3, "pessoas": 4, "palco_apresentacao": 5,
               "objeto_detalhe": 6, "veiculos": 7}
_NARR_LEGADO = {"cronologica": "cronologia", "tematica": "capitulos",
                "emocional": "arco"}


def _ordem_cronologica(takes):
    """Cronologia — a única ordenação que precisa saber de QUE evento o take veio.

    A hora de gravação (creation_time do ORIGINAL) é o único sinal que atravessa
    acervos: quando TODOS os takes têm, ela manda, e dois eventos entram na ordem
    real em que aconteceram. Sem ela não existe sinal comum — o número do arquivo
    é um contador que reinicia por cartão, então ordenar dois eventos por ele
    intercalaria momentos sem relação. Nesse caso blocamos por cartão (na ordem em
    que o editor pediu os acervos) e ordenamos por número DENTRO do bloco.

    Um acervo numa pasta só = um bloco = exatamente a ordem de sempre."""
    if takes and all(t.get("timestamp_gravacao") for t in takes):
        return sorted(takes, key=lambda t: (str(t.get("timestamp_gravacao")),
                                            _chave_num(t), str(t.get("src"))))
    ordem_cartao = {}
    for t in takes:                    # 1ª aparição = ordem em que o pool foi fundido
        ordem_cartao.setdefault(_cartao(t), len(ordem_cartao))
    return sorted(takes, key=lambda t: (ordem_cartao[_cartao(t)], _chave_num(t),
                                        str(t.get("src")), t.get("in", 0.0)))


def _ordena_camada(takes, narrativa):
    """Ordena UMA camada de qualidade (ex.: só o ouro) pela narrativa escolhida.
    `livre` cai em `arco` aqui (o LLM reordena depois, em aplicar_ordem)."""
    narrativa = _NARR_LEGADO.get(narrativa, narrativa)
    if narrativa == "cronologia":
        return _ordem_cronologica(takes)
    if narrativa == "capitulos":
        return sorted(takes, key=lambda t: (_TEMA_ORDEM.get(str(t.get("tema")), 99),
                                            str(t.get("tema")),
                                            -float(t.get("score", 0.0) or 0.0)))
    # arco (default) e livre: energia sintética — abre estabelecendo (aberto/
    # ambiente), sobe pro clímax (hero/score alto), fecha calmo (score médio).
    def _peso_arco(t):
        fr = str(t.get("framing") or "")
        balde = str(t.get("balde") or "")
        abertura = 0 if fr == "aberto" or _TEMA_ORDEM.get(str(t.get("tema")), 9) <= 1 else 1
        hero = 0 if balde == "hero" else 1
        return (abertura, hero, -float(t.get("score", 0.0) or 0.0))
    return sorted(takes, key=_peso_arco)


def ordenar_pool(pool, narrativa, perfil=None):
    """Ordem de PREFERÊNCIA do pool. CAMADA de qualidade preservada: o OURO
    (tier 0) vai primeiro, na narrativa escolhida; variação/dúvida (tier>0) viram
    CAUDA por (tier, -score) — só consumidas na escassez, sem repetir. Aceita os
    nomes novos (arco/capitulos/cronologia/livre) e os legados (cronologica/
    tematica/emocional)."""
    ouro = [t for t in pool if int(t.get("tier", 0)) == 0]
    cauda = [t for t in pool if int(t.get("tier", 0)) > 0]
    cauda.sort(key=lambda t: (int(t.get("tier", 1)), -float(t.get("score", 0.0) or 0.0)))
    ordenado = _ordena_camada(ouro, narrativa) + cauda
    # A receita não escolhe eventos/blocos/drops. Dentro do elenco já escolhido,
    # porém, as ocorrências reservadas precisam chegar à cabeça consumida pelo
    # montador; o restante mantém a ordem narrativa relativa.
    return ([t for t in ordenado if t.get("_assunto_priorizado")] +
            [t for t in ordenado if not t.get("_assunto_priorizado")])


# ---------------------------------------------------------------------------
# Montagem — modo batida (aftermovie na música), 1 camada ou região
# ---------------------------------------------------------------------------
def _dur_bloco(cam):
    """Duração do BLOCO em coords de ARQUIVO da música (o rascunho é sequência nova:
    o vídeo começa em 0 e vai até aqui). Respeita o `duracaoModo` da camada:
    digitada -> duracaoValor; senão -> dur_s da música; fallback 60s.

    CLAMP independente (decisão do editor 2026-07-10): o rascunho NUNCA passa
    do fim da música NA TIMELINE (`musica.fim_timeline`) nem da grade REAL
    medida pelos markers (`grade_efetiva.fim`) — 2ª camada de defesa; a 1ª é o
    painel gerar a grade só até o fim da música. `dur_s` sozinho é a duração do
    ARQUIVO da música e já produziu rascunho de 164s com música de 53s na
    timeline (bug medido em evento real, 2026-07-10)."""
    mus = cam.get("musica") or {}
    if cam.get("duracaoModo") == "digitada" and float(cam.get("duracaoValor") or 0) > 0:
        dur = float(cam["duracaoValor"])
    elif mus.get("dur_s"):
        dur = float(mus["dur_s"])
    elif float(cam.get("duracaoValor") or 0) > 0:
        dur = float(cam["duracaoValor"])
    else:
        dur = 60.0
    anc = _inicio_janela_tl(cam)
    ge = cam.get("grade_efetiva") or {}
    for fim_tl in (mus.get("fim_timeline"), ge.get("fim")):
        if fim_tl is None:
            continue
        teto = float(fim_tl) - anc
        if teto > 0 and dur > teto:
            dur = teto
    return dur


def _grade_bloco(cam):
    """Fase da grade do bloco, em coords de ARQUIVO — ANCORADA no drop (o drop é
    downbeat). Estende pra trás no pre_drop. Sem drop conhecido, ancora em 0.

    Retorna (offset, first_beat, beat):
      offset     = drop_s modulo beat  (fase da grade, em [0, beat))
      first_beat = 1º beat > 0 da grade (onde termina o 1º clipe de vídeo)
      beat       = segundos por batida."""
    beat = M.beat_dur(cam.get("bpm") or 120)
    mus = cam.get("musica") or {}
    drop = mus.get("drop_s")
    if drop is None:
        d = (mus.get("secoes") or {}).get("drop")
        drop = float(d[0]) if (d and len(d) == 2) else 0.0
    drop = float(drop or 0.0)
    offset = (drop - beat * (drop // beat)) if beat > 0 else 0.0
    first_beat = offset if offset > 1e-6 else beat
    return offset, first_beat, beat


def _clip_take(take, cf, fps, dur_s=None, perfil=None):
    """Clipitem a partir de um take (recorte centrado se dur_s dado)."""
    if dur_s is not None and perfil is not None:
        cin, cout = M._corte_centrado(take, dur_s, perfil)
    else:
        cin, cout = float(take["in"]), float(take["out"])
    in_f = int(round(cin * fps))
    out_f = int(round(cout * fps))
    if out_f <= in_f:
        out_f = in_f + 1
    d = out_f - in_f
    return ({"orig": take["orig"], "in_f": in_f, "out_f": out_f,
             "start_f": cf, "end_f": cf + d,
             "nome": take.get("nome") or take["src"], "src": take["src"]}, cf + d)


def _respiro(cam, pool, perfil, fps, cf):
    """1 clipe longo na fronteira (sem novo corte por ~1 compasso do bloco SEGUINTE)."""
    if not pool:
        return [], cf
    bd = M.beat_dur(cam.get("bpm") or 120)
    dur = float(perfil.get("respiro_beats", 4.0)) * bd
    take = max(pool, key=lambda t: t["out"] - t["in"])
    clip, cf = _clip_take(take, cf, fps, dur_s=dur, perfil=perfil)
    return [clip], cf


def _secoes_sinteticas(dur):
    """Arco padrão quando a grade não tem música: calmo → intenso → calmo.

    Sem `secoes` TUDO cai em 'drop' (default de secao_em) = ritmo monótono e o
    clímax vira o vídeo inteiro. O arco sintético devolve variação de pacing
    mesmo em grade criada só por BPM digitado/playhead."""
    return {"pre_drop": [0.0, 0.2 * dur], "drop": [0.2 * dur, 0.85 * dur],
            "fade": [0.85 * dur, dur]}


def _slots_bloco(cam, perfil, rng, estilo, so_fills, ritmo):
    """Slots de UM bloco, 100% em coords de ARQUIVO da música (regra D2):
    grade ancorada no drop; o 1º clipe vai de 0 até o 1º beat da grade; daí em
    diante todo corte cai na grade. Retorna (slots, dur_bloco).

    GRADE DE MARKERS (pedido do editor, 2026-08-01): se a camada trouxer
    `cut_times`/`cutTimes` com 2+ tempos, o ONDE cortar já está decidido — os
    slots são os vãos literais entre os markers dele, sem BPM/arco/cpm. Só a
    escolha de take por slot continua sendo do Diretor."""
    cortes = M.cortes_da_camada(cam)
    if len(cortes) >= 2:
        base = _anchor_tl(cam)
        slots, fundidos = M.planejar_slots_cortes(cortes, cam, t_ref=base)
        if fundidos:
            print(f"AVISO {fundidos} vão(s) menor(es) que {M.MIN_VAO_S}s "
                  "fundido(s) com o vizinho", flush=True)
        return slots, max(0.0, cortes[-1] - base)
    offset, first_beat, beat = _grade_bloco(cam)   # âncora ANTES do arco sintético
    dur_bloco = _dur_bloco(cam)
    secoes = (cam.get("musica") or {}).get("secoes") or {}
    if not secoes:
        # grade sem música apontada (playhead/BPM digitado): a estrutura REAL da
        # trilha da timeline, quando lida, é melhor que o arco sintético — as
        # seções dela são de TIMELINE e vêm pras coords do bloco pela âncora.
        secoes_tl = (cam.get("trilha") or {}).get("secoes") or {}
        secoes = (M.secoes_deslocadas(secoes_tl, _anchor_tl(cam)) if secoes_tl
                  else _secoes_sinteticas(dur_bloco))
        cam = dict(cam)                            # cópia rasa: nunca muta a camada
        mus = dict(cam.get("musica") or {})
        mus["secoes"] = secoes
        cam["musica"] = mus
    resto = M.planejar_slots(first_beat, dur_bloco, cam, perfil, rng, estilo,
                             so_fills=so_fills, ritmo=ritmo)
    if so_fills:
        return resto, dur_bloco
    # 1º clipe: de 0 (início do arquivo) até o 1º beat da grade do drop
    intro = {"t": 0.0, "dur_s": first_beat,
             "beats": (first_beat / beat if beat else 1.0),
             "secao": M.secao_em(0.0, secoes), "burst": False}
    return [intro] + resto, dur_bloco


def _ritmo_do_bloco(ritmo, k):
    """Ritmo do plano p/ o bloco k. Lista legada = só bloco 0; dict = por bloco."""
    if ritmo is None:
        return None
    if isinstance(ritmo, dict):
        return ritmo.get(k) or ritmo.get(str(k))
    return ritmo if k == 0 else None


def _drops_da_camada(cam):
    musica = cam.get("musica") or {}
    brutos = musica.get("drops")
    if not isinstance(brutos, list):
        brutos = [musica.get("drop_s")] if musica.get("drop_s") is not None else []
    saida = []
    for item in brutos:
        try:
            tempo = float(item.get("t") if isinstance(item, dict) else item)
        except (TypeError, ValueError):
            continue
        if math.isfinite(tempo) and tempo >= 0:
            saida.append(tempo)
    return sorted(set(saida))


def _cortar_slots_nas_fronteiras(slots, fronteiras):
    """Divide apenas o slot atravessado; as demais bordas seguem literais."""
    saida = []
    limites = sorted(float(x) for x in fronteiras)
    for slot in slots:
        inicio = float(slot["t"])
        fim = inicio + float(slot["dur_s"])
        bordas = [inicio] + [x for x in limites if inicio + 1e-9 < x < fim - 1e-9] + [fim]
        for a, b in zip(bordas, bordas[1:]):
            if b - a <= 1e-6:
                continue
            parte = dict(slot)
            parte["t"] = a
            parte["dur_s"] = b - a
            saida.append(parte)
    return saida


def _montar_batida_eventos(camadas, pool_ord, perfil, estilo, seed, seq,
                            ordem_eventos, ancoras_editor=None, ritmo=None,
                            so_fills=False):
    """Caminho opt-in: mesma grade, mas um estoque independente por evento."""
    import random

    rng = random.Random(seed)
    fps = float(seq["fps"])
    cams = sorted(camadas, key=lambda c: float(c.get("primeiraBatida") or 0))
    grupos = BE.agrupar_pool(pool_ord, ordem_eventos)
    if len(grupos) < 2:
        return montar_batida(camadas, pool_ord, perfil, estilo, seed, seq,
                             ritmo=ritmo, so_fills=so_fills)

    slots_globais, atracks_clips, momentos, drops = [], [], [], []
    blocos_musicais = []
    cursor_s = 0.0
    for indice_cam, cam in enumerate(cams):
        inicio_bloco_s = cursor_s
        slots, duracao = _slots_bloco(
            cam, perfil, rng, estilo, so_fills, _ritmo_do_bloco(ritmo, indice_cam))
        for slot in slots:
            if float(slot.get("dur_s") or 0.0) <= 1e-6:
                continue
            copia = dict(slot)
            copia["t"] = cursor_s + float(slot["t"])
            slots_globais.append(copia)
        for drop in _drops_da_camada(cam):
            drops.append(cursor_s + drop)
            momentos.append({"t": cursor_s + drop, "tipo": "drop"})
        musica = cam.get("musica") or {}
        for fill in musica.get("fills") or []:
            try:
                tempo_fill = float(fill.get("t") if isinstance(fill, dict) else fill)
            except (TypeError, ValueError):
                continue
            momentos.append({"t": cursor_s + tempo_fill, "tipo": "virada"})
        fonte_audio = cam.get("fonteAudio")
        if fonte_audio:
            clipe = M.clipe_musica(
                fonte_audio, duracao, fps, ate_s=duracao,
                start_f=int(round(cursor_s * fps)))
            if clipe:
                atracks_clips.append(clipe)
        cursor_s += duracao
        blocos_musicais.append({
            "camada": cam.get("id"), "bpm": cam.get("bpm"),
            "dur_s": round(duracao, 2),
            "inicio_s": round(inicio_bloco_s, 2),
            "musica": bool(fonte_audio),
        })

    bpm = float(cams[0].get("bpm") or (cams[0].get("musica") or {}).get("bpm") or 0)
    fase = float((cams[0].get("musica") or {}).get("fase_s") or 0.0)
    plano_blocos = BE.planejar_blocos(
        cursor_s, grupos, bpm=bpm, fase_s=fase, momentos_musicais=momentos)
    avisos_planejamento = [bloco["aviso"] for bloco in plano_blocos
                           if bloco.get("aviso")]
    fronteiras = ([bloco["fim"] for bloco in plano_blocos[:-1]] + drops)
    slots_globais = _cortar_slots_nas_fronteiras(slots_globais, fronteiras)
    pins, avisos = BE.resolver_ancoras(
        ancoras_editor or [], pool_ord, n_drops=len(drops))
    pins, avisos_blocos_ancora = BE.filtrar_ancoras_por_bloco(
        pins, drops, plano_blocos)
    avisos += avisos_blocos_ancora
    grupos_por_nome = dict(grupos)
    clips, repetiu = [], 0
    for bloco in plano_blocos:
        pool_evento = grupos_por_nome[bloco["evento"]]
        slots_evento = [slot for slot in slots_globais
                        if bloco["inicio"] - 1e-9 <= float(slot["t"]) < bloco["fim"] - 1e-9]
        fixos = {}
        for drop_idx, take in pins.items():
            if drop_idx >= len(drops) or BE.evento_do_take(take) != bloco["evento"]:
                continue
            for pos, slot in enumerate(slots_evento):
                if abs(float(slot["t"]) - drops[drop_idx]) <= 1e-6:
                    fixos[pos] = pool_evento.index(take)
                    break
        estado = {}
        perfil_bloco = dict(perfil)
        perfil_bloco.update({"reuso": "nunca", "permitir_repeticao": False,
                             "_sem_repeticao_absoluta": True})
        parte, _ = M.atribuir_takes(
            slots_evento, pool_evento, perfil_bloco, rng, fps, t_ref=0.0,
            cursor_frame=int(round(bloco["inicio"] * fps)), estado=estado,
            fixos=fixos)
        for clip in parte:
            clip["_evento"] = bloco["evento"]
        clips.extend(parte)
        repetiu += int(estado.get("repetiu", 0))
    meta = {"clips": len(clips), "dur_s": round(cursor_s, 2),
            "musica": bool(atracks_clips), "blocos_evento": plano_blocos,
            "blocos": blocos_musicais, "repetiu": repetiu}
    if avisos:
        meta["avisos_ancoras"] = avisos
    if avisos_planejamento:
        meta["avisos_blocos"] = avisos_planejamento
    return [clips], ([atracks_clips] if atracks_clips else []), meta


def montar_batida(camadas, pool_ord, perfil, estilo, seed, seq, ritmo=None,
                  so_fills=False, blocos_evento=None, ancoras_editor=None):
    """Rascunho (sequência NOVA) de cortes na batida, em coords de ARQUIVO da música.

    1 camada = 1 bloco. Multi-BPM região = N blocos CONCATENADOS: bloco k = a música
    da camada k (start no acumulado, in 0, com a SUA grade ancorada no drop); a
    fronteira entre blocos é um respiro (1 compasso do bloco seguinte, take mais longo,
    sem corte novo). A trilha de áudio recebe as N músicas EM SEQUÊNCIA, cada uma SEM
    efeitos e capada no tamanho real usada."""
    if blocos_evento:
        return _montar_batida_eventos(
            camadas, pool_ord, perfil, estilo, seed, seq, blocos_evento,
            ancoras_editor=ancoras_editor, ritmo=ritmo, so_fills=so_fills)
    import random
    rng = random.Random(seed)
    fps = float(seq["fps"])
    cams = sorted(camadas, key=lambda c: float(c.get("primeiraBatida") or 0))
    clips, cf = [], 0
    atracks_clips = []
    blocos = []
    estado = {}                    # consumo único COMPARTILHADO entre os blocos
    drops_por_camada = [_drops_da_camada(cam) for cam in cams]
    total_drops = sum(len(itens) for itens in drops_por_camada)
    pins, avisos_ancoras = BE.resolver_ancoras(
        ancoras_editor or [], pool_ord, n_drops=total_drops)
    if pins:
        estado["reservados"] = {pool_ord.index(take) for take in pins.values()}
    indice_drop_global = 0
    for i, cam in enumerate(cams):
        bloco_ini_f = cf
        slots, dur_bloco = _slots_bloco(cam, perfil, rng, estilo, so_fills,
                                        _ritmo_do_bloco(ritmo, i))
        drops_locais = drops_por_camada[i]
        fixos = {}
        if pins and drops_locais:
            slots = _cortar_slots_nas_fronteiras(slots, drops_locais)
            for indice_local, drop in enumerate(drops_locais):
                take = pins.get(indice_drop_global + indice_local)
                if take is None:
                    continue
                for pos, slot in enumerate(slots):
                    if abs(float(slot["t"]) - drop) <= 1e-6:
                        fixos[pos] = pool_ord.index(take)
                        break
        cl, cf = M.atribuir_takes(slots, pool_ord, perfil, rng, fps,
                                  t_ref=0.0, cursor_frame=cf, estado=estado,
                                  fixos=fixos)
        clips += cl
        indice_drop_global += len(drops_locais)
        if pins:
            # Acervo escasso antes de uma ancora: conserva a lacuna planejada
            # para a proxima grade, sem adiantar a escolha fixada pelo editor.
            cf = max(cf, bloco_ini_f + int(round(dur_bloco * fps)))
        fonte_audio = cam.get("fonteAudio")
        if fonte_audio:
            mus = M.clipe_musica(fonte_audio, dur_bloco, fps,
                                 ate_s=(cf - bloco_ini_f) / fps,
                                 start_f=bloco_ini_f)
            if mus:
                atracks_clips.append(mus)
        blocos.append({"camada": cam.get("id"), "bpm": cam.get("bpm"),
                       "dur_s": round(dur_bloco, 2),
                       "inicio_s": round(bloco_ini_f / fps, 2),
                       "musica": bool(fonte_audio)})
        if i + 1 < len(cams):  # respiro na fronteira = 1 compasso do bloco seguinte
            cl_r, cf = _respiro(cams[i + 1], pool_ord, perfil, fps, cf)
            clips += cl_r
    atracks = [atracks_clips] if atracks_clips else []
    meta = {"clips": len(clips), "dur_s": round(cf / fps, 2),
            "musica": bool(atracks_clips), "blocos": blocos,
            "repetiu": estado.get("repetiu", 0)}
    if avisos_ancoras:
        meta["avisos_ancoras"] = avisos_ancoras
    return [clips], atracks, meta


# ---------------------------------------------------------------------------
# Montagem — modo institucional (fala ouro = esqueleto)
# ---------------------------------------------------------------------------
# As funções de fala viraram módulo NEUTRO (Motor Unificado, spec 2026-07-16):
# o institucional clássico e o motor criativo usam a MESMA segmentação/janelas.
from brain.editar.fala_janelas import (  # noqa: E402,F401
    segmentar_fala, janelas_fala, _merge_intervalos, _tempo_coberto)


def montar_institucional(camadas, movpool_ord, falapool, perfil, estilo, seed, seq,
                         vads=None):
    """Fala ouro = esqueleto (V1, pausas internas cortadas); B-roll na GRADE da
    batida por cima (V2) e nos respiros; depois do fecho, batida pura até a
    duração da música — o vídeo fecha com a trilha (estilo referência: ~metade fala,
    ~metade edição). Clips de fala saem com audio='fala'; B-roll audio='nenhum'."""
    import math
    import random
    rng = random.Random(seed)
    fps = float(seq["fps"])
    cam = sorted(camadas, key=lambda c: float(c.get("primeiraBatida") or 0))[0]
    if not falapool:
        print("AVISO institucional sem fala ouro — caindo pra batida pura", flush=True)
        return montar_batida(camadas, movpool_ord, perfil, estilo, seed, seq)
    offset, first_beat, beat = _grade_bloco(cam)
    dur_musica = _dur_bloco(cam)
    meia = beat / 2.0
    alvo_expor = float(perfil.get("alvo_expor_fala", 0.35))
    estado = {}                                  # consumo único de B-roll no vídeo TODO
    expor_plano = (perfil.get("_expor_segmentos") or {})   # {idx_fala: [ids]} do LLM

    def prox_grade(t):
        k = math.ceil((t - offset) / meia - 1e-9)
        return offset + k * meia

    def _broll_intervalo(t0, t1, cursor):
        """B-roll cobrindo [t0,t1) com cortes NA GRADE."""
        if t1 - t0 < 0.25 or not movpool_ord:
            return [], cursor
        g0 = prox_grade(t0 + 1e-6)
        slots = []
        if g0 > t0 + 1e-6 and g0 < t1:
            slots.append({"t": t0, "dur_s": g0 - t0, "beats": (g0 - t0) / beat,
                          "secao": M.secao_em(t0, (cam.get("musica") or {}).get("secoes") or {}),
                          "burst": False})
        ini = g0 if g0 < t1 else t0
        slots += M.planejar_slots(ini, t1, cam, perfil, rng, estilo)
        cl, _ = M.atribuir_takes(slots, movpool_ord, perfil, rng, fps,
                                 t_ref=t0, cursor_frame=int(round(t0 * fps)),
                                 estado=estado)
        return cl, cursor

    def broll_cheio(t0, t1, cursor):
        """Cobre TODO [t0,t1) (respiros/fecho em V1) — usado onde não há fala."""
        cl, _ = _broll_intervalo(t0, t1, cursor)
        return cl, int(round(t1 * fps))

    def _slots_cobertura(a, b):
        """Slots de ~1 BATIDA na grade cobrindo [a,b) — pra janela curta de
        cobertura o planejar_slots não serve (o piso de 1,08s do institucional
        deixa buracos); aqui os cortes são deliberadamente curtos (os "2 B-rolls
        por emenda" do estilo do editor)."""
        secs = (cam.get("musica") or {}).get("secoes") or {}
        slots, t = [], a
        g = prox_grade(a + 1e-6)
        if g > a + 0.1 and g < b:                     # caco até a grade
            slots.append({"t": a, "dur_s": g - a, "beats": (g - a) / beat,
                          "secao": M.secao_em(a, secs), "burst": False})
            t = g
        while t < b - 0.1:
            d = min(beat, b - t)
            if d < 0.15 and slots:                    # caco final: funde
                slots[-1]["dur_s"] += d
                break
            slots.append({"t": t, "dur_s": d, "beats": d / beat,
                          "secao": M.secao_em(t, secs), "burst": False})
            t += d
        return slots

    def broll_sobre_fala(f_ini_f, f_fim_f, emendas_f, idx_fala):
        """B-roll de V2 SÓ nas janelas a cobrir (janelas_fala): a pessoa aparece
        nos buracos. Devolve (clips, segundos_expostos, segundos_total)."""
        f0, f1 = f_ini_f / fps, f_fim_f / fps
        emendas = [e / fps for e in emendas_f]
        cobrir = janelas_fala(f0, f1, emendas, beat, alvo_expor=alvo_expor,
                              expor_ids=expor_plano.get(idx_fala),
                              offset=offset, meia=meia)
        cl = []
        for a, b in cobrir:
            slots = _slots_cobertura(a, b)
            if not slots or not movpool_ord:
                continue
            parte, _ = M.atribuir_takes(slots, movpool_ord, perfil, rng, fps,
                                        t_ref=a, cursor_frame=int(round(a * fps)),
                                        estado=estado)
            cl += parte
        coberto = _tempo_coberto(cobrir, f0, f1)
        return cl, max(0.0, (f1 - f0) - coberto), (f1 - f0)

    v1, v2, cf = [], [], 0
    corpo_s = 16.0 * beat                        # ~4 compassos de respiro visual
    exp_s = tot_s = 0.0

    def poe_fala(take):
        """Fala (segmentada) em V1. Retorna (ini_f, fim_f, emendas_f) — as emendas
        são as fronteiras internas entre segmentos contíguos (jump cuts)."""
        nonlocal cf
        ini_f = cf
        emendas = []
        segs = segmentar_fala(take, (vads or {}).get(take.get("src")))
        for k, segt in enumerate(segs):
            clipf, cf = _clip_take(segt, cf, fps)
            clipf["audio"] = "fala"
            v1.append(clipf)
            if k < len(segs) - 1:
                emendas.append(cf)                # fronteira = próximo começa aqui
        return ini_f, cf, emendas

    # abertura: 1ª fala em V1 + B-roll SÓ nas janelas de cobertura em V2
    i0, f0, em0 = poe_fala(falapool[0])
    cl2, e_s, t_s = broll_sobre_fala(i0, f0, em0, 0)
    v2 += cl2; exp_s += e_s; tot_s += t_s

    # corpo: respiro de B-roll (V1) antes + fala + B-roll parcial (V2) por cima
    for j, f in enumerate(falapool[1:-1], start=1):
        body, cf = broll_cheio(cf / fps, cf / fps + corpo_s, cf)
        v1 += body
        ii, ff, em = poe_fala(f)
        cl2, e_s, t_s = broll_sobre_fala(ii, ff, em, j)
        v2 += cl2; exp_s += e_s; tot_s += t_s

    # fecho: última fala (se houver mais de uma)
    if len(falapool) > 1:
        body, cf = broll_cheio(cf / fps, cf / fps + corpo_s, cf)
        v1 += body
        ii, ff, em = poe_fala(falapool[-1])
        cl2, e_s, t_s = broll_sobre_fala(ii, ff, em, len(falapool) - 1)
        v2 += cl2; exp_s += e_s; tot_s += t_s

    # segunda metade referência: batida pura até o fim da música (o vídeo fecha com a trilha)
    if cf / fps < dur_musica - 0.5:
        body, cf = broll_cheio(cf / fps, dur_musica, cf)
        v1 += body

    vtracks = [v1, v2] if v2 else [v1]
    fonte_audio = cam.get("fonteAudio")
    mus_dur = float((cam.get("musica") or {}).get("dur_s") or (cf / fps))
    mus = (M.clipe_musica(fonte_audio, mus_dur, fps, ate_s=cf / fps)
           if fonte_audio else None)  # bed capado no tamanho real (fala pode passar da música)
    atracks = [[mus]] if mus else []
    # a FALA tem que TOCAR: os clips de fala (audio=='fala') estao em V1 (video);
    # aqui viram TAMBEM uma track de audio (mesmo trecho do MOV) — senao so' a
    # musica sai e o depoimento fica mudo (bug reportado pelo editor).
    fala_aud = [dict(c) for c in v1 if c.get("audio") == "fala"]
    if fala_aud:
        atracks.append(fala_aud)
    meta = {"falas": len(falapool), "v1": len(v1), "v2_broll": len(v2),
            "dur_s": round(cf / fps, 2), "musica": bool(mus),
            "repetiu": estado.get("repetiu", 0),
            "fala_exposta_pct": round(exp_s / tot_s * 100.0, 1) if tot_s > 0 else None}
    return vtracks, atracks, meta


# ---------------------------------------------------------------------------
# Generativo — DeepSeek planeja; o motor executa
# ---------------------------------------------------------------------------
SYS_DIR = ("Você é um DIRETOR de montagem de vídeo. Recebe uma lista NUMERADA de "
           "takes (com tags/transcrição/grupo/score) e devolve um PLANO de "
           "narrativa. Você NUNCA calcula tempo/timecode — só ordena e roteia. "
           "O motor de edição executa o plano na grade da batida.")


def _key():
    k = os.environ.get("OPENROUTER_API_KEY")
    if k:
        return k.strip()
    env = os.path.join(_RAIZ, ".env")
    if os.path.exists(env):
        for line in open(env, encoding="utf-8"):
            if line.strip().startswith("OPENROUTER_API_KEY"):
                return line.split("=", 1)[1].strip()
    raise RuntimeError("OPENROUTER_API_KEY não encontrada (.env)")


def numerar_takes(pool, limite=140, camadas=None, dur_total=0.0):
    """Takes numerados (id 1..N) com metadados pro LLM (sem timecode).

    v3: manda `tema`/`framing`/`balde` além de sujeito/score/fala — o LLM precisa
    deles pra estabelecer o lugar na abertura, concentrar hero no clímax e nunca
    encostar dois takes do mesmo tema+sujeito."""
    out = []
    for i, t in enumerate(pool[:limite]):
        out.append({"id": i + 1, "fonte": t["src"],
                    "score": round(float(t.get("score", 0.0)), 2),
                    "tema": t.get("tema"), "sujeito": t.get("sujeito") or "",
                    "framing": t.get("framing"), "balde": t.get("balde"),
                    "local": t.get("local"),
                    "fala": (t.get("texto") or "")[:160]})
    if len(camadas or []) > 1:
        return {"regioes": _regioes_do_prompt(camadas, dur_total),
                "takes": out}
    return out


def _instr_generativa(modo, com_regioes=False):
    return (
        "Planeje a montagem destes takes para um vídeo "
        + ("institucional (com falas)." if modo == "institucional" else "no ritmo da música (aftermovie).")
        + " Responda SÓ com JSON:\n"
        '{"ordem":[ids na ordem narrativa],"arco":"frase do arco emocional",'
        '"lettering":[{"apos_id":id,"texto":"curto"}],'
        '"ritmo_por_bloco":[mult 0.5-2.0 por bloco, do começo ao fim]'
        + (',"expor_segmentos":[{"fala":0,"ids":[índices dos segmentos onde a '
           'PESSOA aparece sem B-roll; ~30-40% da fala, sempre incluir o começo]}]}\n'
           if modo == "institucional" else "}\n")
        + ('Se o payload tiver REGIOES, você PODE devolver '
           '"blocos":[{"bloco":n,"ordem":[ids],'
           '"ritmo_por_bloco":[mult 0.5-2.0]}], um por região. '
           'Um take não pode se repetir entre blocos.\n'
           if com_regioes else "")
        + "Regras OBRIGATÓRIAS:\n"
        "- use só ids existentes; cada id no MÁXIMO uma vez (nunca repita take);\n"
        "- NUNCA ponha dois ids seguidos com o mesmo tema E mesmo sujeito;\n"
        "- ABRA estabelecendo o lugar (framing 'aberto' / tema de ambiente/arquitetura);\n"
        "- concentre os melhores (score alto, balde 'hero') no CLÍMAX (meio-fim);\n"
        "- FECHE calmo (score médio, planos mais fechados);\n"
        "- lettering opcional e curto; ritmo>1 = clipes mais longos (calmo), "
        "ritmo<1 = mais curtos (intenso). NÃO invente tempo/segundos."
    )


def _chamar_llm(prompt, model=MODELO_DIRETOR, timeout=120, retries=3):
    body = json.dumps({
        "model": model,
        "messages": [{"role": "system", "content": SYS_DIR},
                     {"role": "user", "content": prompt}],
        "temperature": 0.4, "max_tokens": 1600,
        "response_format": {"type": "json_object"},
        "usage": {"include": True},
    }).encode()
    req = urllib.request.Request(API_URL, data=body, headers={
        "Authorization": f"Bearer {_key()}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://decupa.video",
        "X-Title": "DECUPA.VIDEO - Diretor",
    })
    import time
    for i in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                resp = json.loads(r.read())
            usage = resp.get("usage") if isinstance(resp, dict) else None
            custo = usage.get("cost") if isinstance(usage, dict) else None
            try:
                valor_custo = float(custo)
                custo_estimado = False
            except (TypeError, ValueError):
                valor_custo = 0.0
                custo_estimado = True
            registrar_custo("diretor", model, "usd", valor_custo,
                            detalhe="planejamento generativo",
                            estimado=custo_estimado)
            msg = resp["choices"][0]["message"]
            txt = msg.get("content")
            if isinstance(txt, list):
                txt = " ".join(p.get("text", "") for p in txt if isinstance(p, dict))
            return txt or ""
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and i < retries - 1:
                time.sleep((2 ** i) * 2)
                continue
            raise RuntimeError(f"HTTP {e.code}: {e.read()[:200]}")
        except (urllib.error.URLError, TimeoutError):
            if i < retries - 1:
                time.sleep((2 ** i) * 2)
                continue
            raise
    raise RuntimeError("falha após retries")


def _parse_json(txt):
    try:
        return json.loads(txt)
    except Exception:
        i, j = txt.find("{"), txt.rfind("}")
        if i >= 0 and j > i:
            return json.loads(txt[i:j + 1])
        raise


def validar_plano(plano, n, n_blocos=1):
    """Sanitiza o plano do LLM contra o pool real (ids existentes, clamp de ritmo).

    O LLM só ordena/roteia — aqui garantimos que NADA fora do pool escape e que
    o ritmo fique num intervalo são. Timecode não existe no plano (não validamos)."""
    if not isinstance(plano, dict):
        plano = {}
    blocos = []
    vistos_blocos = set()
    vistos_blocos_takes = set()
    for item in (plano.get("blocos") or []):
        if not isinstance(item, dict):
            continue
        try:
            bloco = int(item.get("bloco"))
        except (TypeError, ValueError):
            continue
        if not 0 <= bloco < n_blocos or bloco in vistos_blocos:
            continue
        vistos_blocos.add(bloco)
        ordem_bloco = []
        for x in (item.get("ordem") or []):
            try:
                k = int(x)
            except (TypeError, ValueError):
                continue
            if 1 <= k <= n and k not in vistos_blocos_takes:
                vistos_blocos_takes.add(k)
                ordem_bloco.append(k)
        ritmo_bloco = []
        for r in (item.get("ritmo_por_bloco") or []):
            try:
                ritmo_bloco.append(max(0.5, min(2.0, float(r))))
            except (TypeError, ValueError):
                continue
        bloco_limpo = {"bloco": bloco, "ordem": ordem_bloco,
                       "ritmo_por_bloco": ritmo_bloco}
        if item.get("arco"):
            bloco_limpo["arco"] = str(item["arco"])[:200]
        blocos.append(bloco_limpo)
    ordem = []
    vistos = set()
    for x in (plano.get("ordem") or []):
        try:
            k = int(x)
        except (TypeError, ValueError):
            continue
        if 1 <= k <= n and k not in vistos:
            vistos.add(k)
            ordem.append(k)
    if not ordem:
        ordem = list(range(1, n + 1))
    lettering = []
    for it in (plano.get("lettering") or []):
        if not isinstance(it, dict):
            continue
        try:
            aid = int(it.get("apos_id"))
        except (TypeError, ValueError):
            continue
        if 1 <= aid <= n and it.get("texto"):
            lettering.append({"apos_id": aid, "texto": str(it["texto"])[:60]})
    ritmo = []
    for r in (plano.get("ritmo_por_bloco") or []):
        try:
            ritmo.append(max(0.5, min(2.0, float(r))))
        except (TypeError, ValueError):
            continue
    # institucional: segmentos de cada fala onde a PESSOA aparece (opcional)
    expor = {}
    for it in (plano.get("expor_segmentos") or []):
        if not isinstance(it, dict):
            continue
        try:
            fi = int(it.get("fala"))
        except (TypeError, ValueError):
            continue
        ids = []
        for x in (it.get("ids") or []):
            try:
                ids.append(int(x))
            except (TypeError, ValueError):
                continue
        if ids:
            expor[fi] = ids
    validado = {"ordem": ordem, "arco": str(plano.get("arco", ""))[:200],
                "lettering": lettering, "ritmo_por_bloco": ritmo,
                "expor_segmentos": expor}
    if plano.get("blocos"):
        validado["blocos"] = blocos
    return validado


def plano_para_execucao(plano):
    """Normaliza blocos em ordem global e ritmo indexado; legado passa igual."""
    blocos = (plano or {}).get("blocos")
    if not blocos:
        return {"ordem": (plano or {}).get("ordem") or [],
                "ritmo": (plano or {}).get("ritmo_por_bloco")}
    ordenados = sorted(blocos, key=lambda b: int(b.get("bloco") or 0))
    ordem, ritmo = [], {}
    for bloco in ordenados:
        ordem.extend(int(x) for x in (bloco.get("ordem") or []))
        if bloco.get("ritmo_por_bloco"):
            ritmo[int(bloco["bloco"])] = [
                min(2.0, max(0.5, float(r)))
                for r in bloco["ritmo_por_bloco"]]
    return {"ordem": ordem, "ritmo": ritmo}


def plano_generativo(pool, modo, model=MODELO_DIRETOR, camadas=None,
                     dur_total=0.0):
    """Chama o LLM e devolve o plano JÁ validado (ids/clamp)."""
    if camadas and dur_total <= 0:
        for cam in camadas:
            mus = cam.get("musica") or {}
            off = mus.get("offset_timeline")
            inicio = float(off if off is not None
                           else cam.get("primeiraBatida") or 0.0)
            fim = mus.get("fim_timeline")
            dur_total = max(dur_total, float(fim) if fim is not None
                            else inicio + float(mus.get("dur_s") or 0.0))
    takes = numerar_takes(pool, camadas=camadas, dur_total=dur_total)
    com_regioes = isinstance(takes, dict)
    prompt = (_instr_generativa(modo, com_regioes=com_regioes) + "\n\nTAKES:\n" +
              json.dumps(takes, ensure_ascii=False))
    txt = _chamar_llm(prompt, model=model)
    return validar_plano(_parse_json(txt), len(pool),
                         n_blocos=max(1, len(camadas or [])))


def aplicar_ordem(pool, plano):
    """Reordena o pool pela `ordem` do plano (1-based); sobras vão pro fim.

    CAMADA preservada: o plano reordena só o OURO (tier 0); variação/dúvida
    (tier>0) viram cauda por (tier,-score) — o LLM não promove take fraco pro
    meio do vídeo, e a escassez continua descendo sem repetir."""
    ordem = plano.get("ordem") or []
    novo, usados = [], set()
    for k in ordem:
        idx = k - 1
        if 0 <= idx < len(pool) and int(pool[idx].get("tier", 0)) == 0:
            novo.append(pool[idx])
            usados.add(idx)
    for i, t in enumerate(pool):                # sobras do ouro, na ordem original
        if i not in usados and int(t.get("tier", 0)) == 0:
            novo.append(t)
    cauda = [t for t in pool if int(t.get("tier", 0)) > 0]
    cauda.sort(key=lambda t: (int(t.get("tier", 1)), -float(t.get("score", 0.0) or 0.0)))
    return novo + cauda


def resolver_lettering(plano, pool, vtracks, fps):
    """Depois da montagem, converte o lettering do plano ({apos_id, texto}) pra
    tempos do RASCUNHO: t = fim do 1º clipe cujo take (src) é o do `apos_id`.

    `apos_id` é 1-based sobre o pool ORIGINAL (o que o LLM numerou). Retorna a lista
    no formato que `texto.py --plano` aceita: [{"t": s, "texto": "..."}]. Takes que
    não caíram em nenhum clipe são pulados."""
    lettering = (plano or {}).get("lettering") or []
    if not lettering or not vtracks:
        return []
    fim_por_src = {}                       # 1ª aparição de cada src (V1 primeiro)
    for track in vtracks:
        for c in track:
            s = c.get("src")
            if s is not None and s not in fim_por_src:
                fim_por_src[s] = c["end_f"]
    out = []
    for it in lettering:
        try:
            idx = int(it.get("apos_id")) - 1
        except (TypeError, ValueError):
            continue
        if not (0 <= idx < len(pool)):
            continue
        src = pool[idx].get("src")
        if src in fim_por_src:
            out.append({"t": round(fim_por_src[src] / float(fps), 3),
                        "texto": str(it.get("texto", ""))[:80]})
    out.sort(key=lambda x: x["t"])
    return out


# ---------------------------------------------------------------------------
# Execução de UMA opção + batch
# ---------------------------------------------------------------------------
def _carregar_receita_criativa(path):
    """Carrega a receita explicitamente escolhida. Nunca seleciona uma por tipo."""
    if not path:
        return None, "--receita-criativa nao informado"
    try:
        with open(path, encoding="utf-8") as f:
            receita = json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        return None, f"nao consegui ler a receita: {e}"
    if not isinstance(receita, dict):
        return None, "receita criativa nao e um objeto JSON"
    return receita, None


def carregar_fala_existente(valor):
    """Carrega somente uma speechLayer pronta e referencial da timeline."""
    if not valor:
        return None
    if isinstance(valor, dict):
        camada = dict(valor)
    elif isinstance(valor, (str, os.PathLike)):
        with open(os.fspath(valor), encoding="utf-8") as arquivo:
            camada = json.load(arquivo)
    else:
        raise TypeError("a fala existente precisa ser um objeto ou caminho JSON")
    if not isinstance(camada, dict) or camada.get("mode") != "existingTimeline":
        raise ValueError("a origem não é uma fala selecionada na timeline")
    if camada.get("status") != "ready" or not isinstance(camada.get("transcript"), dict):
        raise ValueError("a fala selecionada ainda não foi transcrita e adotada")
    if not camada.get("sequenceId") or not camada.get("cuts"):
        raise ValueError("a fala selecionada perdeu a referência da timeline")
    return camada


def _anchor_tl(cam):
    """Onde o bloco desta camada começa na timeline REAL da edição: o offset da
    música (startSeq - inPoint, salvo pelo painel) ou a 1ª batida digitada."""
    mus = cam.get("musica") or {}
    if mus.get("offset_timeline") is not None:
        return float(mus["offset_timeline"])
    return float(cam.get("primeiraBatida") or 0.0)


def _inicio_janela_tl(cam):
    """Onde começa, na timeline, o RECORTE audível usado pela montagem.

    ``offset_timeline`` converte um tempo absoluto do arquivo de música para a
    timeline (timeline = arquivo + offset). Os slots do Diretor, porém, são
    locais à janela selecionada: começam em zero. Logo a âncora deles é
    ``sourceIn + offset`` (equivalente a ``clipeMusicaStartSeq``), não o offset
    sozinho. Sem a janela nova, preserva o contrato das grades antigas.
    """
    mus = cam.get("musica") or {}
    if (mus.get("offset_timeline") is not None and
            mus.get("sourceIn") is not None):
        return float(mus["offset_timeline"]) + float(mus["sourceIn"])
    if cam.get("clipeMusicaStartSeq") is not None:
        return float(cam["clipeMusicaStartSeq"])
    return _anchor_tl(cam)


def _regiao_bate_com_camada(regiao, camada):
    """A região armada em "Montar por região" vem de regioes() do painel
    (fluxo.js), que usa a 1ª BATIDA da camada como início — não o
    offset_timeline. Comparar a região contra _anchor_tl (que prioriza
    offset_timeline) compara duas referências DIFERENTES: a música quase
    nunca tem a 1ª batida bem em cima do offset_timeline (a distância entre
    as duas é o próprio "fase" da batida), então esse gate recusava toda
    região armada pelo botão oficial do painel, sempre — mesmo sem
    nenhuma edição/deriva real da grade depois de armar (achado ao vivo,
    Rodada 4). Usa a MESMA referência (1ª batida) dos dois lados: só
    recusa se a grade tiver mesmo se movido depois que a região foi
    armada."""
    primeira = float(camada.get("primeiraBatida") or 0.0)
    return regiao[0] - 1e-6 <= primeira <= regiao[1] + 1e-6


def _janelas_das_camadas(camadas, dur_total):
    """[(t0, t1)] por camada: da 1ª batida dela até a próxima (regra das regiões)."""
    ordenadas = sorted(range(len(camadas)),
                       key=lambda i: float(camadas[i].get("primeiraBatida") or 0.0))
    inicio = {i: float(camadas[i].get("primeiraBatida") or 0.0) for i in ordenadas}
    fim = {}
    for pos, i in enumerate(ordenadas):
        fim[i] = (inicio[ordenadas[pos + 1]] if pos + 1 < len(ordenadas)
                  else max(dur_total, inicio[i]))
    return [(inicio[i], fim[i]) for i in range(len(camadas))]


def _janelas_grade_do_contexto(ctx):
    """Janelas de beat das camadas, cobrindo a duração conhecida da obra."""
    camadas = ctx.get("camadas") or []
    dur_total = float((ctx.get("trilha") or {}).get("dur_s") or 0.0)
    dur_total = max(
        dur_total,
        max((float(cam.get("primeiraBatida") or 0.0) + _dur_bloco(cam)
             for cam in camadas), default=0.0),
    )
    janelas_grade = []
    for cam, (t0, t1) in zip(
            camadas, _janelas_das_camadas(camadas, dur_total)):
        bpm = float(cam.get("bpm") or 0.0)
        if bpm > 0:
            janelas_grade.append(
                {"inicio": t0, "fim": t1, "beat": 60.0 / bpm})
    return janelas_grade


def _regioes_do_prompt(camadas, dur_total):
    """Resume cada grade sem expor timecode absoluto da obra ao LLM."""
    regioes = []
    janelas = _janelas_das_camadas(camadas, dur_total)
    ordem = sorted(range(len(camadas)),
                   key=lambda i: float(camadas[i].get("primeiraBatida") or 0.0))
    for bloco, i in enumerate(ordem):
        cam = camadas[i]
        t0, t1 = janelas[i]
        mus = cam.get("musica") or {}
        off_original = mus.get("offset_timeline")
        off = float(off_original if off_original is not None else t0)
        drops_rel = [round(float(drop) + off - t0, 2)
                     for drop in (mus.get("drops") or [])]
        regioes.append({"bloco": bloco, "id": str(cam.get("id") or ""),
                        "bpm": cam.get("bpm"), "dur_s": round(t1 - t0, 2),
                        "drops_rel": drops_rel})
    return regioes


def _perfil_fala_existente(ctx):
    """Combina o padrão atual com a exposição explícita da receita escolhida."""
    perfil = dict(ctx.get("perfil") or {})
    receita = ctx.get("receita_criativa")
    if not isinstance(receita, dict):
        return perfil
    fontes = [receita]
    for chave in ("perfil", "fala", "speech"):
        if isinstance(receita.get(chave), dict):
            fontes.append(receita[chave])
    for fonte in fontes:
        for chave in ("alvo_expor_fala", "alvo_expor", "exposicao"):
            if fonte.get(chave) is not None:
                perfil["alvo_expor_fala"] = fonte[chave]
                return perfil
    return perfil


def _beat_da_fala_existente(ctx):
    cortes = (ctx.get("fala_existente") or {}).get("cuts") or []
    inicio = min((float(c.get("timelineStart") or 0.0) for c in cortes), default=0.0)
    camadas = ctx.get("camadas") or []
    candidatas = sorted(camadas, key=_anchor_tl)
    camada = candidatas[0] if candidatas else None
    for item in candidatas:
        if _anchor_tl(item) <= inicio + 1e-6:
            camada = item
    if camada is None:
        raise ValueError("a fala selecionada não tem uma grade musical para a receita")
    _, _, beat = _grade_bloco(camada)
    return beat


def _cobrir_fala_existente(clips, ctx):
    """Filtra a montagem da receita para o aplicador estritamente video-only."""
    return FC.planejar_fala_existente(
        clips, ctx["fala_existente"], beat=_beat_da_fala_existente(ctx),
        perfil=_perfil_fala_existente(ctx),
        janelas_grade=_janelas_grade_do_contexto(ctx))


def carimbar_proxies(clips, *pools):
    """Recoloca o proxy conhecido depois das transformacoes do montador.

    Os motores criativos trabalham apenas com o original; este passo final e
    deliberadamente aditivo e nao troca o caminho usado no XML.
    """
    por_original = {}
    for pool in pools:
        for take in pool or []:
            original = take.get("orig")
            proxy = take.get("proxy")
            if original and proxy:
                chave = os.path.normcase(os.path.normpath(str(original)))
                por_original[chave] = proxy
    for clip in clips or []:
        original = clip.get("orig")
        if not original or clip.get("proxy"):
            continue
        proxy = por_original.get(os.path.normcase(os.path.normpath(str(original))))
        if proxy:
            clip["proxy"] = proxy
    return clips


def clips_para_timeline(vtracks, camadas, meta, fps):
    """Converte os clips do rascunho (coords CONCATENADAS, bloco após bloco) pra
    posições na timeline de edição: cada bloco cola na âncora da sua camada.

    FRAME-LOCK: âncora e bases snapam pro frame e TODO tempo sai no boundary
    exato (f/fps). `_start_f` e `_dur_f` são inteiros e o host planta `_start_f`
    em ticks nativos da sequência, sem depender de floor/round dos segundos.

    É o contrato do 'montar direto na edição': o painel aplica estes clips por
    overwriteClip na «DECUPA.VIDEO ▸ EDIÇÃO x» — a trilha de áudio do usuário fica."""
    cams = sorted(camadas, key=lambda c: float(c.get("primeiraBatida") or 0))
    faixas = []
    for b in ((meta or {}).get("blocos") or []):
        cam = next((c for c in cams if c.get("id") == b.get("camada")),
                   cams[0] if cams else {})
        faixas.append((int(round(float(b.get("inicio_s") or 0.0) * fps)),
                       int(round(_inicio_janela_tl(cam) * fps))))
    if not faixas:
        anc0 = int(round((_inicio_janela_tl(cams[0]) if cams else 0.0) * fps))
        faixas = [(0, anc0)]
    faixas.sort()

    def _frame_exato(f):
        return f / fps

    out = []
    for ti, track in enumerate(vtracks):
        fila = []
        for c in track:
            base_f, anc_f = faixas[0]
            for fx in faixas:
                if c["start_f"] >= fx[0] - 1:
                    base_f, anc_f = fx
            fila.append({"orig": c["orig"], "_in_f": c["in_f"], "_out_f": c["out_f"],
                         "_start_f": anc_f + c["start_f"] - base_f,
                         "_dur_f": c["end_f"] - c["start_f"],
                         "track": ti, "audio": c.get("audio") or "nenhum",
                         "_evento": c.get("_evento")})
        fila.sort(key=lambda x: x["_start_f"])
        # OVERSHOOT anti-microgap: quando o arquivo tem fps ≠ da sequência, a
        # re-quantização come 1-2 frames do fim; se o PRÓXIMO clipe é contíguo,
        # estica o out em 2 frames — o overwrite seguinte apara a sobra exata.
        for a, b in zip(fila, fila[1:]):
            if abs((a["_start_f"] + a["_dur_f"]) - b["_start_f"]) <= 1:
                a["_out_f"] += 2
        for c in fila:
            convertido = {"orig": c["orig"], "in": _frame_exato(c["_in_f"]),
                        "out": _frame_exato(c["_out_f"]),
                        "start": _frame_exato(c["_start_f"]),
                        "end": _frame_exato(c["_start_f"] + c["_dur_f"]),
                        "dur_timeline_s": c["_dur_f"] / fps,
                        "_start_f": c["_start_f"], "_dur_f": c["_dur_f"],
                        "track": c["track"], "audio": c["audio"]}
            if c.get("_evento"):
                convertido["_evento"] = c["_evento"]
            out.append(convertido)
    out.sort(key=lambda x: (x["track"], x["start"]))
    return out


def enquadrar_clips(clips, seq, orientacoes):
    """Carimba o plano Motion de cada vídeo com a política única `preencher`.

    A conta usa dimensões EXIBIDAS. Assim Sony já vertical recebe rotação zero;
    Display Matrix também recebe zero no Motion (o host já a aplica); somente um
    override manual explícito produz rotação adicional.
    """
    # Chamadores/testes legados que constroem `ctx` à mão não têm o cache F12;
    # nesse contrato antigo, preservar o clips.json byte-a-byte é mais seguro do
    # que inventar dimensões. O caminho de produção sempre traz o mapa do pool.
    if not isinstance(orientacoes, dict) or not orientacoes:
        return clips
    seq_w, seq_h = float((seq or {}).get("w") or 0), float((seq or {}).get("h") or 0)
    if not (seq_w > 0 and seq_h > 0):
        raise ValueError("a sequência não tem largura e altura para enquadrar")
    for clip in clips or []:
        meta = _valor_por_original(orientacoes, clip.get("orig"))
        exibida = meta.get("exibida") if isinstance(meta, dict) else None
        try:
            largura, altura = float(exibida[0]), float(exibida[1])
        except (TypeError, ValueError, IndexError):
            clip["enquadramento"] = {
                "politica": "preencher", "aplicar": False,
                "motivo": "sem_orientacao", "degradado": True,
            }
            continue
        if not (largura > 0 and altura > 0):
            clip["enquadramento"] = {
                "politica": "preencher", "aplicar": False,
                "motivo": "sem_orientacao", "degradado": True,
            }
            continue
        clip["enquadramento"] = {
            "politica": "preencher", "aplicar": True,
            "escala": round(max(seq_w / largura, seq_h / altura) * 100.0, 6),
            "rotacao": ORIENTACAO._normalizar_rotacao(meta.get("rotacaoAplicar", 0)),
            "larguraExibida": int(round(largura)),
            "alturaExibida": int(round(altura)),
            "rotacaoMetadado": ORIENTACAO._normalizar_rotacao(
                meta.get("rotacaoMetadado", 0)),
            "proveniencia": str(meta.get("proveniencia") or "dimensions"),
            "degradado": bool(meta.get("degradado")),
        }
    return clips


class CoberturaIncompleta(RuntimeError):
    """O plano deixou um trecho da duração-alvo sem imagem."""


def _tempo_leigo(segundos):
    segundos = max(0, float(segundos or 0.0))
    minutos = int(segundos // 60)
    resto = segundos - minutos * 60
    if abs(resto - round(resto)) < 0.005:
        return f"{minutos}:{int(round(resto)):02d}"
    return f"{minutos}:{resto:05.2f}".replace(".", ",")


def _batida_da_camada(cam):
    """Segundos por batida da grade por BPM — 0 quando a camada é de markers
    ou não tem BPM (aí não existe «1ª guia» pra tolerar ponta nenhuma)."""
    if len(M.cortes_da_camada(cam)) >= 2:
        return 0.0
    try:
        bpm = float(cam.get("bpm") or 0.0)
    except (TypeError, ValueError):
        return 0.0
    return 60.0 / bpm if bpm > 0 else 0.0


def _takes_para_cobrir(cam, inicio, fim):
    """Estimativa leiga de quantos takes cobririam o vão: um por guia da grade
    (BPM × passo), um por vão de marker, ou um só quando não há grade."""
    dur = max(0.0, float(fim) - float(inicio))
    cortes = M.cortes_da_camada(cam)
    if len(cortes) >= 2:
        n = sum(1 for a, b in zip(cortes, cortes[1:])
                if b > inicio + 1e-9 and a < fim - 1e-9)
        return max(1, n)
    batida = _batida_da_camada(cam)
    if batida <= 0:
        return 1
    try:
        passo = float(cam.get("passo") or 1.0)
    except (TypeError, ValueError):
        passo = 1.0
    guia = batida * (passo if passo > 0 else 1.0)
    return max(1, int(round(dur / guia)))


def _faltas_de_cobertura(clips, camadas, fps):
    """Vãos sem imagem dentro da região-alvo de cada camada.

    Cada vão vem com ``camada``, ``inicio``, ``fim`` e ``takes`` (estimativa
    leiga). Vão MENOR QUE UMA BATIDA encostado no começo da região (antes da
    1ª guia — a fase da música, que quase nunca cai no zero) ou no fim (depois
    da última guia) ganha ``ponta`` = "inicio"/"fim": não é falta de material,
    é o pedaço da música que a grade não ladrilha. O plano na batida começa na
    1ª guia; sem esta marca, o aceite vivo de 26/08 recusava 224 s de plano
    por «faltam 0,16 s entre 0:00 e 0:00,16».
    """
    fps = float(fps or 0.0)
    if fps <= 0:
        raise ValueError("O FPS da sequência precisa ser maior que zero.")
    tolerancia = 1.0 / fps
    intervalos = []
    for clip in clips or []:
        if not isinstance(clip, dict) or clip.get("desabilitado") is True:
            continue
        if clip.get("start") is not None:
            inicio = float(clip.get("start") or 0.0)
        elif clip.get("_start_f") is not None:
            inicio = float(clip["_start_f"]) / fps
        else:
            continue
        if clip.get("end") is not None:
            fim = float(clip.get("end") or 0.0)
        elif clip.get("dur_timeline_s") is not None:
            fim = inicio + float(clip.get("dur_timeline_s") or 0.0)
        elif clip.get("_dur_f") is not None:
            fim = inicio + float(clip["_dur_f"]) / fps
        else:
            continue
        if fim > inicio:
            intervalos.append((inicio, fim))
    intervalos.sort()

    faltas = []
    duracao_alvo = 0.0
    for indice, cam in enumerate(camadas or []):
        cortes_cam = M.cortes_da_camada(cam)
        if len(cortes_cam) >= 2:
            # Grade de MARKERS (WP1 → WP5f): a região-alvo é do 1º ao último
            # marker do editor — a mesma âncora do adapter criativo. Medir pela
            # música (offset 0) acusava «faltam 0,71 s entre 0:00 e 0:00,71»
            # quando o 1º marker não estava no zero (aceite vivo de 26/08).
            alvo_inicio, alvo_fim = float(cortes_cam[0]), float(cortes_cam[-1])
        else:
            alvo_inicio = _inicio_janela_tl(cam)
            alvo_fim = alvo_inicio + _dur_bloco(cam)
        if alvo_fim <= alvo_inicio:
            continue
        duracao_alvo += alvo_fim - alvo_inicio
        faltas_cam = []
        cursor = alvo_inicio
        for clip_inicio, clip_fim in intervalos:
            if clip_fim <= alvo_inicio or clip_inicio >= alvo_fim:
                continue
            inicio = max(alvo_inicio, clip_inicio)
            fim = min(alvo_fim, clip_fim)
            if inicio - cursor > tolerancia + 1e-9:
                faltas_cam.append({"camada": str(cam.get("id") or indice + 1),
                                   "inicio": cursor, "fim": inicio})
            cursor = max(cursor, fim)
            if cursor >= alvo_fim - tolerancia:
                break
        if alvo_fim - cursor > tolerancia + 1e-9:
            faltas_cam.append({"camada": str(cam.get("id") or indice + 1),
                               "inicio": cursor, "fim": alvo_fim})
        batida = _batida_da_camada(cam)
        for falta in faltas_cam:
            falta["takes"] = _takes_para_cobrir(cam, falta["inicio"], falta["fim"])
            falta["ponta"] = None
            dur = falta["fim"] - falta["inicio"]
            if batida <= 0 or dur >= batida - 1e-6:
                continue
            encosta_inicio = falta["inicio"] <= alvo_inicio + 1e-9
            encosta_fim = falta["fim"] >= alvo_fim - 1e-9
            # ponta = vão da fase com imagem do outro lado; região inteira
            # vazia (encosta nos dois lados) é falta de verdade
            if encosta_inicio and not encosta_fim:
                falta["ponta"] = "inicio"
            elif encosta_fim and not encosta_inicio:
                falta["ponta"] = "fim"
        faltas.extend(faltas_cam)
    return faltas, duracao_alvo, tolerancia


def completar_cobertura_segura(clips, camadas, pool, perfil, fps,
                               blocos_evento=None):
    """Reconcilia a cobertura com o footage aprovado, medido em frames/segundos.

    A escada é: reserva inédita, alongamento permitido e, só com consentimento,
    repetição. A grade, o CPM, o score e a classificação não são alterados.
    """
    fps = float(fps or 0.0)
    saida = [dict(c) for c in (clips or [])]
    blocos_evento = list(blocos_evento or [])
    perfil = perfil or {}

    def evento_no_tempo(tempo_timeline):
        if not blocos_evento:
            return ""
        acumulado = 0.0
        relativo = None
        for cam in sorted(camadas or [], key=_inicio_janela_tl):
            inicio_cam = _inicio_janela_tl(cam)
            duracao_cam = _dur_bloco(cam)
            if inicio_cam - 1e-6 <= tempo_timeline < inicio_cam + duracao_cam - 1e-6:
                relativo = acumulado + max(0.0, tempo_timeline - inicio_cam)
                break
            acumulado += duracao_cam
        if relativo is None:
            relativo = tempo_timeline - (_inicio_janela_tl((camadas or [{}])[0]))
        for bloco in blocos_evento:
            if (float(bloco.get("inicio") or 0.0) - 1e-6 <= relativo <
                    float(bloco.get("fim") or 0.0) - 1e-6):
                return str(bloco.get("evento") or "")
        return ""

    def chave_orig(item):
        return str(item.get("orig") or "").replace("\\", "/").lower()

    por_orig = {}
    for take in pool or []:
        if isinstance(take, dict) and take.get("orig"):
            por_orig.setdefault(chave_orig(take), []).append(take)

    adicionados = 0

    def adicionar_take(take, cursor_f, fim_f, evento_falta, repeticao=False,
                       substituir_marker=False):
        """Recorta dentro do take aprovado e encaixa no trecho descoberto."""
        limite_in_f = int(math.ceil(float(take["in"]) * fps - 1e-9))
        limite_out_f = int(math.floor(float(take["out"]) * fps + 1e-9))
        dur_f = min(fim_f - cursor_f, limite_out_f - limite_in_f)
        if dur_f <= 1:
            return 0
        try:
            if repeticao:
                import random
                nuso = sum(chave_orig(c) == chave_orig(take) for c in saida)
                cin, cout = M._corte_reuso(
                    take, dur_f / fps, perfil, nuso, random.Random(nuso))
            else:
                cin, cout = M._corte_centrado(take, dur_f / fps, perfil)
        except (KeyError, TypeError, ValueError):
            cin = float(take["in"])
            cout = min(float(take["out"]), cin + dur_f / fps)
        in_f = max(limite_in_f, int(round(cin * fps)))
        out_f = min(limite_out_f, int(round(cout * fps)), in_f + dur_f)
        dur_f = out_f - in_f
        if dur_f <= 1:
            return 0
        novo = {
            "orig": take["orig"], "in": in_f / fps, "out": out_f / fps,
            "start": cursor_f / fps, "end": (cursor_f + dur_f) / fps,
            "dur_timeline_s": dur_f / fps, "_start_f": cursor_f,
            "_dur_f": dur_f, "track": 0, "audio": "nenhum",
        }
        if evento_falta:
            novo["_evento"] = evento_falta
        if any("take_id" in c for c in saida):
            sufixo = "cobertura-repetida" if repeticao else "cobertura"
            novo.update({
                "take_id": str(take.get("src") or chave_orig(take)) + "#" + sufixo,
                "movimento": "cobertura", "ritmo": None,
            })
        if substituir_marker:
            saida[:] = [
                c for c in saida
                if int(c.get("track") or 0) != 0
                or int(round(float(c.get("start") or 0.0) * fps)) < cursor_f
                or int(round(float(c.get("start") or 0.0) * fps)) >= fim_f
            ]
        saida.append(novo)
        return dur_f

    def maximo_alongavel(clip_motor, desejado):
        """Maior extensão aceita pela regra existente do montador."""
        baixo, alto = 0, max(0, int(desejado))
        while baixo < alto:
            meio = (baixo + alto + 1) // 2
            if M._pode_alongar(
                    clip_motor, meio,
                    float(perfil.get("alongar_max") or 1.6), fps):
                baixo = meio
            else:
                alto = meio - 1
        return baixo

    def fatias_da_falta(falta):
        """Divide a falta nos vãos literais dos markers, sem mover suas bordas."""
        inicio = float(falta["inicio"])
        fim = float(falta["fim"])
        camada_id = str(falta.get("camada") or "")
        for indice, camada in enumerate(camadas or []):
            if str(camada.get("id") or indice + 1) != camada_id:
                continue
            cortes = M.cortes_da_camada(camada)
            if len(cortes) < 2:
                break
            fatias = []
            for marcador_in, marcador_out in zip(cortes, cortes[1:]):
                if marcador_out <= inicio or marcador_in >= fim:
                    continue
                fatias.append({
                    "inicio_f": int(round(max(inicio, marcador_in) * fps)),
                    "fim_f": int(round(min(fim, marcador_out) * fps)),
                    "marker_inicio_f": int(round(marcador_in * fps)),
                    "marker_fim_f": int(round(marcador_out * fps)),
                })
            return fatias
        return [{"inicio_f": int(round(inicio * fps)),
                 "fim_f": int(round(fim * fps)),
                 "marker_inicio_f": None, "marker_fim_f": None}]

    def take_do_clip(clip):
        """O take aprovado de onde este clip saiu (o que contém o in/out dele)."""
        takes_orig = por_orig.get(chave_orig(clip)) or []
        if not takes_orig:
            return None
        return next((t for t in takes_orig
                     if float(t.get("in") or 0) <= float(clip.get("in") or 0) + 1 / fps
                     and float(t.get("out") or 0) >= float(clip.get("out") or 0) - 1 / fps),
                    takes_orig[0])

    def absorver_ponta(falta):
        """Vão menor que uma batida na borda da região: o take vizinho passa a
        cobrir a borda (o 1º take começa no zero / o último vai até o fim)
        usando a folga que o take aprovado já tem — cabeça primeiro (o corte
        na guia não muda de frame), depois cauda (o conteúdo desliza uns
        frames). Nunca inventa frame, nunca repete arquivo, nunca cria corte.
        Sem folga nenhuma o vão fica tolerado: a região efetiva começa na 1ª
        guia (ou termina na última)."""
        cabeca = falta.get("ponta") == "inicio"
        inicio_f = int(round(float(falta["inicio"]) * fps))
        fim_f = int(round(float(falta["fim"]) * fps))
        vizinho = None
        for clip in saida:
            if clip.get("ritmo"):
                continue
            ini_c = int(round(float(clip.get("start") or 0.0) * fps))
            fim_c = int(round(float(clip.get("end") or 0.0) * fps))
            if cabeca:
                if ini_c >= fim_f - 1 and (vizinho is None or ini_c <
                        int(round(float(vizinho.get("start") or 0.0) * fps))):
                    vizinho = clip
            elif fim_c <= inicio_f + 1 and (vizinho is None or fim_c >
                    int(round(float(vizinho.get("end") or 0.0) * fps))):
                vizinho = clip
        if vizinho is None:
            return False
        start_f = int(round(float(vizinho.get("start") or 0.0) * fps))
        end_f = int(round(float(vizinho.get("end") or 0.0) * fps))
        precisa = (start_f - inicio_f) if cabeca else (fim_f - end_f)
        encostado = (start_f - fim_f <= 1) if cabeca else (inicio_f - end_f <= 1)
        if precisa <= 0 or not encostado:
            return False
        take = take_do_clip(vizinho)
        if take is None:
            return False
        take_in_f = int(math.ceil(float(take.get("in") or 0.0) * fps - 1e-9))
        take_out_f = int(math.floor(float(take.get("out") or 0.0) * fps + 1e-9))
        in_f = int(round(float(vizinho.get("in") or 0.0) * fps))
        out_f = int(round(float(vizinho.get("out") or 0.0) * fps))
        folga_cabeca = max(0, in_f - take_in_f)
        folga_cauda = max(0, take_out_f - out_f)
        if cabeca:
            pela_cabeca = min(precisa, folga_cabeca)
            pela_cauda = min(precisa - pela_cabeca, folga_cauda)
        else:
            pela_cauda = min(precisa, folga_cauda)
            pela_cabeca = min(precisa - pela_cauda, folga_cabeca)
        ganho = pela_cabeca + pela_cauda
        if ganho <= 0:
            return False
        in_f -= pela_cabeca
        out_f += pela_cauda
        if cabeca:
            start_f -= ganho
        else:
            end_f += ganho
        dur_f = end_f - start_f
        vizinho.update({
            "in": in_f / fps, "out": out_f / fps,
            "start": start_f / fps, "end": end_f / fps,
            "dur_timeline_s": dur_f / fps,
            "_start_f": start_f, "_dur_f": dur_f,
        })
        return True

    # 0) PONTAS: o vão da fase (menor que uma batida) antes da 1ª guia ou
    # depois da última não é falta de material — o take vizinho absorve o que
    # a folga dele permitir e o resto fica tolerado (nunca vira take-relâmpago
    # de outro arquivo, nunca recusa o plano). Achado ao vivo 26/08: c9 com a
    # 1ª batida em 0,234 s e 224 s cobertos caía em «faltam 0,16 s entre 0:00
    # e 0:00,16». Os passos seguintes só cuidam de falta de verdade.
    faltas, _, tolerancia = _faltas_de_cobertura(saida, camadas, fps)
    for falta in faltas:
        if falta.get("ponta"):
            absorver_ponta(falta)

    # 1) RESERVA: esgota takes inéditos compatíveis antes de alongar/repetir.
    usados = {chave_orig(c) for c in saida if c.get("orig")}
    candidatos = []
    for ordem, take in enumerate(pool or []):
        if not isinstance(take, dict) or not take.get("orig"):
            continue
        chave = chave_orig(take)
        if chave in usados or float(take.get("out") or 0) <= float(take.get("in") or 0):
            continue
        candidatos.append((int(take.get("tier", 0)), ordem, take))
    candidatos.sort(key=lambda item: (item[0], item[1]))
    candidatos = [item[2] for item in candidatos]
    faltas, _, tolerancia = _faltas_de_cobertura(saida, camadas, fps)
    for falta in faltas:
        if falta.get("ponta"):
            continue
        evento_falta = evento_no_tempo(float(falta["inicio"]) + tolerancia)
        for fatia in fatias_da_falta(falta):
            marker = fatia["marker_inicio_f"] is not None
            cursor_f = (fatia["marker_inicio_f"] if marker
                        else fatia["inicio_f"])
            fim_f = fatia["marker_fim_f"] if marker else fatia["fim_f"]
            while fim_f - cursor_f > 1 and candidatos:
                posicao = next((i for i, candidato in enumerate(candidatos)
                                if (not evento_falta or
                                    BE.evento_do_take(candidato) == evento_falta)
                                and (not marker or int(round(
                                    (float(candidato["out"]) -
                                     float(candidato["in"])) * fps)) >=
                                    fim_f - cursor_f)), None)
                if posicao is None:
                    break
                take = candidatos.pop(posicao)
                chave = chave_orig(take)
                if chave in usados:
                    continue
                dur_f = adicionar_take(
                    take, cursor_f, fim_f, evento_falta,
                    substituir_marker=marker)
                if not dur_f:
                    continue
                cursor_f += dur_f
                usados.add(chave)
                adicionados += 1

    # 2) ALONGAR: amplia o próprio clip contíguo usando handles que ainda estão
    # DENTRO do take aprovado. Não há repetição nem frame inventado.
    faltas, _, tolerancia = _faltas_de_cobertura(saida, camadas, fps)
    for falta in faltas:
        if falta.get("ponta"):
            continue
        evento_falta = evento_no_tempo(float(falta["inicio"]) + tolerancia)
        inicio_f = int(round(float(falta["inicio"]) * fps))
        fim_f = int(round(float(falta["fim"]) * fps))
        anterior = None
        for clip in saida:
            clip_fim = int(round(float(clip.get("end") or 0.0) * fps))
            if not clip.get("ritmo") and clip_fim <= inicio_f + 1 and (anterior is None or
                    clip_fim > int(round(float(anterior.get("end") or 0.0) * fps))):
                anterior = clip
        if (anterior is None or (evento_falta and
                str(anterior.get("_evento") or "") != evento_falta) or
                inicio_f - int(round(float(anterior.get("end") or 0.0) * fps)) > 1):
            continue
        takes_orig = por_orig.get(chave_orig(anterior)) or []
        if evento_falta:
            takes_orig = [t for t in takes_orig
                          if BE.evento_do_take(t) == evento_falta]
        if not takes_orig:
            continue
        take = next((t for t in takes_orig
                     if float(t.get("in") or 0) <= float(anterior.get("in") or 0) + 1 / fps
                     and float(t.get("out") or 0) >= float(anterior.get("out") or 0) - 1 / fps),
                    takes_orig[0])
        atual_in_f = int(round(float(anterior.get("in") or 0.0) * fps))
        atual_out_f = int(round(float(anterior.get("out") or 0.0) * fps))
        take_in_f = int(math.ceil(float(take.get("in") or 0.0) * fps - 1e-9))
        take_out_f = int(math.floor(float(take.get("out") or 0.0) * fps + 1e-9))
        precisa = fim_f - inicio_f
        start_f = int(round(float(anterior.get("start") or 0.0) * fps))
        end_f = int(round(float(anterior.get("end") or 0.0) * fps))
        base_f = int(anterior.get("_dur_base_f") or max(1, end_f - start_f))
        motor = {"out_f": atual_out_f, "_take_out_f": take_out_f,
                 "start_f": start_f, "end_f": end_f,
                 "_dur_base_f": base_f}
        cresce_out = maximo_alongavel(
            motor, min(precisa, max(0, take_out_f - atual_out_f)))
        atual_out_f += cresce_out
        precisa -= cresce_out
        motor = {"out_f": 0, "_take_out_f": max(0, atual_in_f - take_in_f),
                 "start_f": start_f, "end_f": end_f + cresce_out,
                 "_dur_base_f": base_f}
        cresce_in = maximo_alongavel(
            motor, min(precisa, max(0, atual_in_f - take_in_f)))
        atual_in_f -= cresce_in
        precisa -= cresce_in
        if cresce_out or cresce_in:
            dur_f = atual_out_f - atual_in_f
            anterior.update({
                "in": atual_in_f / fps, "out": atual_out_f / fps,
                "end": (start_f + dur_f) / fps, "dur_timeline_s": dur_f / fps,
                "_start_f": start_f, "_dur_f": dur_f,
            })

    # Espelho do bloco acima: lacuna SEM nenhum clip terminando antes dela —
    # p.ex. o motor criativo começa no 1º beat da grade, não na âncora 0.0
    # (achado ao vivo na Rodada 4: CoberturaIncompleta sempre no início,
    # mesmo com um take ainda de sobra pra esticar). Estica o PRÓXIMO clip
    # pra TRÁS usando o handle que o take dele já tem — mesma garantia do
    # bloco anterior: não repete arquivo, não inventa frame, não estica além
    # do trecho aprovado. O fim do clip não muda, só o início.
    faltas, _, tolerancia = _faltas_de_cobertura(saida, camadas, fps)
    for falta in faltas:
        if falta.get("ponta"):
            continue
        evento_falta = evento_no_tempo(float(falta["inicio"]) + tolerancia)
        inicio_f = int(round(float(falta["inicio"]) * fps))
        fim_f = int(round(float(falta["fim"]) * fps))
        tem_anterior = any(
            not clip.get("ritmo") and
            int(round(float(clip.get("end") or 0.0) * fps)) <= inicio_f + 1
            for clip in saida)
        if tem_anterior:
            continue
        seguinte = None
        for clip in saida:
            clip_ini = int(round(float(clip.get("start") or 0.0) * fps))
            if not clip.get("ritmo") and clip_ini >= fim_f - 1 and (seguinte is None or
                    clip_ini < int(round(float(seguinte.get("start") or 0.0) * fps))):
                seguinte = clip
        if (seguinte is None or (evento_falta and
                str(seguinte.get("_evento") or "") != evento_falta) or
                int(round(float(seguinte.get("start") or 0.0) * fps)) - fim_f > 1):
            continue
        takes_orig = por_orig.get(chave_orig(seguinte)) or []
        if evento_falta:
            takes_orig = [t for t in takes_orig
                          if BE.evento_do_take(t) == evento_falta]
        if not takes_orig:
            continue
        take = next((t for t in takes_orig
                     if float(t.get("in") or 0) <= float(seguinte.get("in") or 0) + 1 / fps
                     and float(t.get("out") or 0) >= float(seguinte.get("out") or 0) - 1 / fps),
                    takes_orig[0])
        atual_in_f = int(round(float(seguinte.get("in") or 0.0) * fps))
        atual_out_f = int(round(float(seguinte.get("out") or 0.0) * fps))
        take_in_f = int(math.ceil(float(take.get("in") or 0.0) * fps - 1e-9))
        precisa = fim_f - inicio_f
        start_f = int(round(float(seguinte.get("start") or 0.0) * fps))
        end_f = int(round(float(seguinte.get("end") or 0.0) * fps))
        base_f = int(seguinte.get("_dur_base_f") or max(1, end_f - start_f))
        motor = {"out_f": 0, "_take_out_f": max(0, atual_in_f - take_in_f),
                 "start_f": start_f, "end_f": end_f,
                 "_dur_base_f": base_f}
        cresce_in = maximo_alongavel(
            motor, min(precisa, max(0, atual_in_f - take_in_f)))
        if cresce_in:
            atual_in_f -= cresce_in
            dur_f = atual_out_f - atual_in_f
            start_f = end_f - dur_f
            seguinte.update({
                "in": atual_in_f / fps, "start": start_f / fps,
                "dur_timeline_s": dur_f / fps,
                "_start_f": start_f, "_dur_f": dur_f,
            })

    # 3) REPETIR: só depois de reserva e alongamento, e apenas com consentimento.
    if perfil.get("permitir_repeticao"):
        faltas, _, tolerancia = _faltas_de_cobertura(saida, camadas, fps)
        for falta in faltas:
            if falta.get("ponta"):
                continue
            evento_falta = evento_no_tempo(float(falta["inicio"]) + tolerancia)
            for fatia in fatias_da_falta(falta):
                marker = fatia["marker_inicio_f"] is not None
                cursor_f = (fatia["marker_inicio_f"] if marker
                            else fatia["inicio_f"])
                fim_f = fatia["marker_fim_f"] if marker else fatia["fim_f"]
                repetiveis = [
                    t for t in (pool or [])
                    if isinstance(t, dict) and t.get("orig")
                    and float(t.get("out") or 0) > float(t.get("in") or 0)
                    and (not evento_falta or BE.evento_do_take(t) == evento_falta)
                    and (not marker or int(round(
                        (float(t["out"]) - float(t["in"])) * fps)) >=
                        fim_f - cursor_f)
                ]
                while fim_f - cursor_f > 1 and repetiveis:
                    anterior = max(
                        (c for c in saida
                         if int(round(float(c.get("end") or 0.0) * fps)) <= cursor_f + 1),
                        key=lambda c: float(c.get("end") or 0.0), default=None)
                    takes_anteriores = por_orig.get(chave_orig(anterior)) if anterior else []
                    prev_ts = M._ts_key(takes_anteriores[0]) if takes_anteriores else None
                    escolha = M._escolher_repeticao(
                        repetiveis, prev_ts, fim_f - cursor_f, fps)
                    if escolha is None:
                        break
                    dur_f = adicionar_take(
                        repetiveis[escolha], cursor_f, fim_f, evento_falta,
                        repeticao=True, substituir_marker=marker)
                    if not dur_f:
                        repetiveis.pop(escolha)
                        continue
                    cursor_f += dur_f
                    adicionados += 1
    saida.sort(key=lambda c: (int(c.get("track") or 0), float(c.get("start") or 0)))
    return {"clips": saida, "adicionados": adicionados}


def validar_cobertura_total(clips, camadas, fps):
    """Exige imagem em toda região-alvo, tolerando no máximo um frame.

    A união de todas as faixas de vídeo é usada: no institucional, por exemplo,
    a pessoa pode cobrir um intervalo enquanto o B-roll respira em outra faixa.
    O gate roda antes de qualquer artefato ser gravado.
    """
    faltas, duracao_alvo, tolerancia = _faltas_de_cobertura(clips, camadas, fps)
    # o vão da fase nas bordas (menor que uma batida) não é falta de material:
    # a região efetiva começa na 1ª guia / termina na última
    pontas = [f for f in faltas if f.get("ponta")]
    reais = [f for f in faltas if not f.get("ponta")]
    if reais:
        raise CoberturaIncompleta(_texto_plano_incompleto(reais))
    return {"ok": True, "faltas": [], "duracao_alvo_s": duracao_alvo,
            "tolerancia_s": tolerancia, "pontas_toleradas": pontas}


def _texto_plano_incompleto(faltas):
    """Recusa leiga: quantos segundos e quantos takes faltam na região da 1ª
    falta, e onde começa o buraco. Só entra aqui falta de material de verdade."""
    primeira = faltas[0]
    da_regiao = [f for f in faltas if f["camada"] == primeira["camada"]]
    total = sum(f["fim"] - f["inicio"] for f in da_regiao)
    takes = sum(int(f.get("takes") or 1) for f in da_regiao)
    onde = "entre %s e %s" % (_tempo_leigo(primeira["inicio"]),
                              _tempo_leigo(primeira["fim"]))
    if len(da_regiao) > 1:
        onde = "em %d trechos (o primeiro %s)" % (len(da_regiao), onde)
    quantos = "1 take" if takes == 1 else "uns %d takes" % takes
    return ("Plano incompleto: na região %s faltam %s s de imagem %s — "
            "dá pra cobrir com %s a mais. Nada foi gravado." % (
                primeira["camada"], f"{total:.2f}".replace(".", ","),
                onde, quantos))


_EFEITOS_FAMILIAS = ("flash", "bounce", "glitch", "flicker")
_EFEITOS_CAPS = {"flash": 2, "bounce": 2, "glitch": 1, "flicker": 1}
_EFEITOS_PRESET = {
    "flash": "assinatura", "bounce": "assinatura",
    "glitch": "pulso", "flicker": "skip",
}
_EFEITOS_INTENSIDADE = {
    "flash": 80, "bounce": 65, "glitch": 55, "flicker": 55,
}


def _drops_timeline(camadas):
    """Drops conhecidos em coordenadas da timeline real."""
    out = []
    for cam in camadas or []:
        mus = cam.get("musica") or {}
        brutos = mus.get("drops")
        if not isinstance(brutos, list):
            brutos = []
        if not brutos and mus.get("drop_s") is not None:
            brutos = [mus.get("drop_s")]
        if not brutos:
            sec = (mus.get("secoes") or {}).get("drop")
            if sec and len(sec) == 2:
                brutos = [sec[0]]
        for drop in brutos:
            valor = drop.get("t") if isinstance(drop, dict) else drop
            if valor is not None:
                out.append(_anchor_tl(cam) + float(valor))
    return sorted(set(round(x, 6) for x in out))


def planejar_efeitos(clips_tl, camadas, fps, letra, seed, estilo,
                     efeitos_on=False, permitidos=None):
    """Planeja efeitos opcionais sobre clips que existirão na timeline.

    O alvo usa track/start/end explícitos, o mesmo endereço que o JSX consegue
    reencontrar depois de ``criarAplicarClips``. O orçamento é deliberadamente
    contido: evita abertura/fecho, clips longos (proxy conservador de
    hero/respiro), vizinhança de drop e pulsos separados por pelo menos 4 s.
    """
    permitidos = [str(x).lower() for x in (permitidos or [])
                  if str(x).lower() in _EFEITOS_FAMILIAS]
    permitidos = [x for x in _EFEITOS_FAMILIAS if x in permitidos]
    base = {
        "schema_version": 2,
        "fps": float(fps),
        "meta": {
            "schema_version": 2,
            "efeitos_on": bool(efeitos_on),
            "permitidos": permitidos if efeitos_on else [],
            "efeitos": {
                "on": bool(efeitos_on),
                "permitidos": permitidos if efeitos_on else [],
                "capacidades": dict((f, True) for f in _EFEITOS_FAMILIAS),
            },
            "seed": int(seed),
            "caps": dict(_EFEITOS_CAPS),
        },
        "eventos": [],
        "efeitos": [],
    }
    if not efeitos_on or not permitidos or not clips_tl:
        return base

    # Efeito visual vai no plano de B-roll superior. No modo batida isto é V1;
    # no institucional, V3 quando houver cobertura sobre a fala.
    broll = [c for c in clips_tl if c.get("audio") != "fala"]
    if not broll:
        return base
    track = max(int(c.get("track", 0)) for c in broll)
    clips = sorted((c for c in broll if int(c.get("track", 0)) == track),
                   key=lambda c: float(c.get("start", 0)))
    if len(clips) < 3:
        return base

    def _dur(c):
        return max(0.0, float(c.get("out", 0)) - float(c.get("in", 0)))

    durs = sorted(_dur(c) for c in clips if _dur(c) > 0)
    # Topo de 15% fica reservado: normalmente é respiro/hero, e não há rótulo
    # de movimento no contrato antigo de clips para identificá-lo diretamente.
    idx_longo = min(len(durs) - 1, int(math.floor(len(durs) * 0.85)))
    lim_longo = durs[idx_longo] if durs else 0.0
    drops = _drops_timeline(camadas)
    candidatos = []
    for c in clips[1:-1]:
        st, dur = float(c.get("start", 0)), _dur(c)
        end = st + dur
        if dur < 0.45 or (lim_longo > 0 and dur > lim_longo + 1e-6):
            continue
        if any(st - 0.75 <= d <= end + 0.75 for d in drops):
            continue
        candidatos.append((c, st, end, dur))
    if not candidatos:
        return base

    ini = min(float(c.get("start", 0)) for c in clips)
    fim = max(float(c.get("start", 0)) + _dur(c) for c in clips)
    span = max(0.0, fim - ini)
    teto_estilo = {"calmo": 2, "padrao": 4, "intenso": 6}.get(estilo, 4)
    budget = min(8, teto_estilo, max(1, int(span // 12.0)), len(candidatos))
    caps_usados = dict((f, 0) for f in _EFEITOS_FAMILIAS)

    # Amostragem uniforme: determinística e sem formar uma rajada acidental no
    # começo da sequência. A seed varia a rotação das famílias, não os endereços.
    ordem = sorted(candidatos, key=lambda x: x[1])
    escolhidos = []
    for slot in range(budget):
        alvo_i = int(round((slot + 1) * (len(ordem) + 1) / float(budget + 1))) - 1
        for delta in range(len(ordem)):
            cand = ordem[(alvo_i + delta) % len(ordem)]
            if cand in escolhidos:
                continue
            if any(abs(cand[1] - x[1]) < 4.0 for x in escolhidos):
                continue
            escolhidos.append(cand)
            break
    escolhidos.sort(key=lambda x: x[1])

    fam_cursor = int(seed) % len(permitidos)
    for c, st, end, dur in escolhidos:
        fam = None
        for k in range(len(permitidos)):
            teste = permitidos[(fam_cursor + k) % len(permitidos)]
            if caps_usados[teste] < _EFEITOS_CAPS[teste]:
                fam = teste
                fam_cursor = (fam_cursor + k + 1) % len(permitidos)
                break
        if fam is None:
            break
        caps_usados[fam] += 1
        frame = int(round(st * float(fps)))
        evento_id = f"evt_{letra}_v{track + 1}_{frame:07d}"
        alvo = {
            "track": track,
            "start": round(st, 6),
            "end": round(end, 6),
            "path": c.get("orig") or "",
        }
        base["eventos"].append({
            "id": evento_id, "track": track,
            "start": alvo["start"], "end": alvo["end"],
        })
        dur_frames = {"flash": 6, "bounce": 8,
                      "glitch": 5, "flicker": 8}[fam]
        params = {"intensidade": _EFEITOS_INTENSIDADE[fam]}
        if fam == "flash":
            # O pico nasce no MIOLO do recorte OURO. Um frame depois do IN
            # ainda podia ser exatamente a borda suja que o editor descartou.
            # A janela-fonte explícita deixa essa escolha auditável sem mudar
            # o endereço do TrackItem usado pelo host.
            at = st + dur / 2.0
            source_at = float(c.get("in", 0)) + dur / 2.0
            meia_janela = dur_frames / float(fps) / 2.0
            params.update({
                "source_at": round(source_at, 6),
                "source_window_in": round(source_at - meia_janela, 6),
                "source_window_out": round(source_at + meia_janela, 6),
            })
        else:
            at = st + 1.0 / float(fps)
        params["at"] = round(at, 6)
        base["efeitos"].append({
            "id": f"fx_{fam}_{evento_id}",
            "evento_id": evento_id,
            "familia": fam,
            "variante": _EFEITOS_PRESET[fam],
            "t_timeline_s": round(at, 6),
            "dur_s": round(dur_frames / float(fps), 6),
            "ativo": True,
            "params": params,
            "alvo": alvo,
        })
    base["meta"]["planejados"] = len(base["efeitos"])
    return base


def _seq_formato(vibe, seq_manifests, fps_timeline=None):
    """Formato-mãe da sequência: default 5888x3312@29.97, sobrescrito pelo
    campo `sequencia` dos manifests da memória (e por vibe.sequencia se houver).

    O fps medido na sequência-alvo é a última palavra: o setup pode ter sido
    criado em outra cadência e não deve deslocar os cortes no Premiere.
    """
    seq = {"fps": 29.97, "w": 5888, "h": 3312}
    fontes = list(seq_manifests) + [vibe.get("sequencia")]
    for src in fontes:
        if isinstance(src, dict):
            seq.update({k: src[k] for k in ("fps", "w", "h") if src.get(k)})
    try:
        fps_real = float(fps_timeline or 0)
    except (TypeError, ValueError):
        fps_real = 0
    if 0 < fps_real <= 240:
        seq["fps"] = fps_real
    return seq


def _rodar_opcao_criativo(letra, cfg, ctx):
    """Executa o opt-in avançado mantendo os três artefatos legados."""
    if DC is None:
        raise RuntimeError(f"modulo do motor criativo indisponivel: {_DC_IMPORT_ERROR}")
    fala_existente = ctx.get("fala_existente")
    if fala_existente:
        # A receita monta só a parte visual. Passar pelo institucional criaria
        # outra fala, exatamente o que esta origem referencial proíbe.
        ctx_receita = dict(ctx)
        ctx_receita["modo"] = "batida"
        resultado = DC.executar(
            ctx_receita, ctx["receita_criativa"], seed=cfg["seed"],
            ousadia=float(ctx.get("ousadia_criativa", 0.5)),
            aceitar_optical_flow=False, track=0,
            cronologico=ctx.get("cronologico"),
            ordem_fixa=bool(ctx.get("ordem_fixa")),
            permitir_repeticao=bool(ctx.get("repetir")))
    elif ctx.get("modo") == "institucional":
        # Fase 3 do Motor Unificado: fala âncora + preenchimento criativo.
        from brain.editar import diretor_criativo_institucional as DCI
        resultado = DCI.executar_institucional(
            ctx, ctx["receita_criativa"], seed=cfg["seed"],
            ousadia=float(ctx.get("ousadia_criativa", 0.5)))
    else:
        resultado = DC.executar(
            ctx, ctx["receita_criativa"], seed=cfg["seed"],
            ousadia=float(ctx.get("ousadia_criativa", 0.5)),
            aceitar_optical_flow=False, track=0,
            cronologico=ctx.get("cronologico"),
            ordem_fixa=bool(ctx.get("ordem_fixa")),
            permitir_repeticao=bool(ctx.get("repetir")))
    fps = float((ctx.get("seq") or {}).get("fps") or 0.0)
    cortes_fixos = bool(((resultado.get("partitura") or {}).get("meta") or {})
                        .get("cortes_fixos"))
    if cortes_fixos:
        # Grade de MARKERS: a cobertura É exatamente os vãos do editor. Completar
        # por cima criaria corte fora dos markers (o "21 → 48" da gravação).
        cobertura = {"clips": list(resultado.get("clips") or []), "adicionados": 0}
    else:
        cobertura = completar_cobertura_segura(
            resultado.get("clips") or [], ctx.get("camadas") or [],
            ctx.get("pool") or [], ctx.get("perfil") or {}, fps,
            blocos_evento=(resultado.get("meta") or {}).get("blocos_evento"))
    resultado["clips"] = cobertura["clips"]
    if cobertura["adicionados"]:
        resultado.setdefault("meta", {})["cobertura_adicionada"] = cobertura["adicionados"]
    vazios_decl = (resultado.get("meta") or {}).get("vaos_vazios") or {}
    if cortes_fixos and isinstance(vazios_decl, dict) and vazios_decl.get("indices"):
        # WP5f (F4): os buracos são EXATAMENTE os vãos declarados vazios — o
        # editor vê a lista e escolhe completar; recusar aqui seria o erro antigo.
        print("AVISO " + str(vazios_decl.get("texto") or ""), flush=True)
    else:
        validar_cobertura_total(resultado["clips"], ctx.get("camadas") or [], fps)
    if fala_existente:
        plano_fala = _cobrir_fala_existente(resultado["clips"], ctx)
        resultado.update(plano_fala)
        # Os eventos foram endereçados na montagem completa; depois do recorte
        # eles poderiam apontar para um TrackItem que não será plantado.
        resultado["eventos_ritmo"] = []
        resultado.setdefault("meta", {})["fala_existente"] = True
    enquadrar_clips(resultado["clips"], ctx["seq"], ctx.get("orientacoes") or {})
    carimbar_pilha(resultado["clips"], ctx.get("pool") or [])
    resultado["balanco"] = _balanco(ctx, resultado["clips"], ctx.get("pool") or [],
                                    meta=resultado.get("meta") or {})   # WP5f (F7)
    return DC.gravar_saida_atual(
        resultado, ctx, letra, cfg, planejar_efeitos=planejar_efeitos)


def _encurtar(texto, limite):
    """wp5g (G2/c): corta no espaço, nunca no meio de uma palavra."""
    texto = str(texto or "")
    if len(texto) <= limite:
        return texto
    corte = texto.rfind(" ", 0, limite)
    if corte < int(limite * 0.6):
        corte = limite
    return texto[:corte].rstrip(" ,;.") + "…"


def _texto_vaos_todos(vazios, total):
    """wp5g (G2): o recado de «nenhum vão foi preenchido», inteiro e em leigo.

    O texto longo com a lista de horários de cada vão (o do adapter) estourava o
    limite e chegava ao painel cortado no meio de uma palavra. Aqui o recado é
    curto por construção: quantos vãos, quais números, e o que o editor pode
    fazer — o gesto de verdade está no cartão da fila."""
    n = len(vazios)
    faixa = (str(vazios[0]) if n == 1
             else "%s…%s" % (vazios[0], vazios[-1]) if n > 6
             else ", ".join(str(i) for i in vazios))
    quantos = ("o vão nº %s" % faixa if n == 1 else "os %d vãos (nº %s)" % (n, faixa))
    de = (" de %d" % total) if total and total != n else ""
    return ("faltou material para " + quantos + de +
            " dos seus markers: o material escolhido não tinha take para eles. "
            "Nada foi inventado e nada foi montado. Complete com outra pilha "
            "(Dúvida, Variação, Descartados), aproxime os markers ou traga "
            "takes mais longos.")


def rodar_opcao(letra, cfg, ctx):
    """Monta uma opção (A/B/C) e grava RASCUNHO_<letra>.xml. Retorna dict de resumo."""
    if ctx.get("motor_criativo"):
        motivo = ctx.get("receita_criativa_erro")
        if motivo or not isinstance(ctx.get("receita_criativa"), dict):
            detalhe = motivo or "sem receita"
            raise SystemExit(
                "ERRO não consegui gerar sua ideia com a configuração escolhida: "
                f"{detalhe}. Não usei outro motor e não criei uma montagem diferente.")
        try:
            return _rodar_opcao_criativo(letra, cfg, ctx)
        except CoberturaIncompleta:
            raise
        except Exception as e:
            # wp5g (G2): «faltou material para TODOS os vãos» não é um defeito
            # opaco — é um recado com número. Ele sai em linha de máquina (VAOS)
            # para a fila virar o gesto «completar com…», e em texto INTEIRO
            # (nunca cortado no meio de uma palavra) para quem lê.
            vazios = [int(i) for i in (getattr(e, "vaos_vazios", None) or [])]
            if vazios:
                total = int(getattr(e, "vaos_total", 0) or len(vazios))
                print("VAOS " + json.dumps({"vazios": vazios, "total": total},
                                           ensure_ascii=False), flush=True)
                raise SystemExit("ERRO " + _texto_vaos_todos(vazios, total))
            detalhe = f"{type(e).__name__}: {_encurtar(str(e), 180)}"
            raise SystemExit(
                "ERRO não consegui gerar sua ideia com a configuração escolhida: "
                f"{detalhe}. Não usei outro motor e não criei uma montagem diferente.")
    modo = ctx["modo"]
    perfil = ctx["perfil"]
    seq = ctx["seq"]
    estilo = cfg["estilo"]
    seed = cfg["seed"]
    # v3: a NARRATIVA (arco/capitulos/cronologia/livre) é o eixo; aceita os nomes
    # legados (estrategia) pra retrocompat do batch A/B/C
    narrativa = cfg.get("narrativa") or cfg.get("estrategia") or "arco"
    if ctx.get("ordem") == "cronologica":
        narrativa = "cronologia"      # WP5f (F1): a ordem escolhida manda
    estrategia = narrativa
    ritmo = None
    plano = None

    pool = ctx["pool"]
    # WP5f (F1): «a minha» ordem = a lista como veio (ordenar_pool reordenaria)
    pool_ord = list(pool) if ctx.get("ordem_fixa") else ordenar_pool(pool, narrativa, perfil)

    if ctx.get("plano_por_opcao"):
        plano = ctx["plano_por_opcao"].get(letra)
    elif ctx.get("generativo") and ctx.get("plano_base") is not None:
        plano = ctx["plano_base"]
    if plano:
        execucao = plano_para_execucao(plano)
        # ordem do LLM SÓ na narrativa "livre" — com narrativa fixa o plano
        # contribui ritmo/lettering/exposição mas NUNCA sobrescreve a ordem
        # que o usuário escolheu (auditoria 2026-07-08)
        if narrativa == "livre":
            pool_ord = aplicar_ordem(pool, execucao)
        ritmo = execucao.get("ritmo") or None
        # institucional: passa os segmentos EXPOSTOS (pessoa aparece) do LLM pro motor
        if plano.get("expor_segmentos"):
            perfil = dict(perfil)
            perfil["_expor_segmentos"] = plano["expor_segmentos"]

    fala_existente = ctx.get("fala_existente")
    if fala_existente:
        vtracks, atracks, meta = montar_batida(
            ctx["camadas"], pool_ord, perfil, estilo, seed, seq, ritmo=ritmo,
            so_fills=ctx.get("so_fills", False),
            blocos_evento=ctx.get("blocos_evento"),
            ancoras_editor=ctx.get("ancoras_editor"))
    elif modo == "institucional":
        falapool = ctx["falapool"]
        vtracks, atracks, meta = montar_institucional(
            ctx["camadas"], pool_ord, falapool, perfil, estilo, seed, seq,
            vads=ctx.get("vads_fala"))
    else:
        vtracks, atracks, meta = montar_batida(
            ctx["camadas"], pool_ord, perfil, estilo, seed, seq, ritmo=ritmo,
            so_fills=ctx.get("so_fills", False),
            blocos_evento=ctx.get("blocos_evento"),
            ancoras_editor=ctx.get("ancoras_editor"))

    # entrega paralela pro 'montar direto na edição': clips em coords da TIMELINE
    clips_tl = clips_para_timeline(vtracks, ctx["camadas"], meta, float(seq["fps"]))
    cobertura = completar_cobertura_segura(
        clips_tl, ctx["camadas"], pool_ord, perfil, float(seq["fps"]),
        blocos_evento=meta.get("blocos_evento"))
    clips_tl = cobertura["clips"]
    if cobertura["adicionados"]:
        meta["cobertura_adicionada"] = cobertura["adicionados"]
    if modo == "institucional" and not fala_existente:
        # sobe tudo 1 track: V2 = fala/corpo (áudio pareado cai no A2, trilha do
        # usuário no A1 fica), V3 = B-roll por cima da fala
        for c in clips_tl:
            c["track"] += 1
    clips_base = clips_tl
    entrega_clips = {"clips": clips_base}
    if fala_existente:
        entrega_clips = _cobrir_fala_existente(clips_base, ctx)
    elif ctx.get("roteiro_fala"):
        camadas_fala = ctx["camadas"]
        camada_fala = camadas_fala[0]
        _, _, beat_fala = _grade_bloco(camada_fala)
        janelas_grade = _janelas_grade_do_contexto(ctx)
        entrega_clips = FM.aplicar_roteiro_fala(
            entrega_clips, ctx["roteiro_fala"],
            musica=camada_fala.get("musica") or {}, fps=float(seq["fps"]),
            beat=beat_fala, ancora=_anchor_tl(camada_fala),
            perfil=ctx.get("perfil"), janelas_grade=janelas_grade,
        )
    clips_tl = entrega_clips["clips"]
    if not fala_existente:
        validar_cobertura_total(clips_tl, ctx["camadas"], float(seq["fps"]))
    enquadrar_clips(clips_tl, seq, ctx.get("orientacoes") or {})
    carimbar_proxies(clips_tl, pool_ord, ctx.get("falapool") or [])
    clips_base = clips_tl

    # Só produz artefatos depois do gate: uma recusa nunca deixa um XML/JSON
    # curto parecer um rascunho válido no painel.
    xml = M.montar_xmeml(seq, vtracks, atracks, ctx["resolucoes"],
                         seq_nome=f"RASCUNHO_{letra}")
    path = os.path.join(ctx["pasta"], f"RASCUNHO_{letra}.xml")
    with open(path, "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"XML {path}", flush=True)
    carimbar_pilha(clips_tl, pool_ord)
    balanco = _balanco(ctx, clips_tl, pool_ord)          # WP5f (F7)
    pclips = os.path.join(ctx["pasta"], f"RASCUNHO_{letra}_clips.json")
    dados_clips = {"fps": seq["fps"], "clips": clips_tl, "balanco": balanco}
    for chave in ("ducking", "zonas_fala", "avisos", "applicationMode",
                  "sequenceId", "targetVideoTrack", "zonas_cobertura",
                  "zonas_expostas", "emendas_obrigatorias",
                  "alvo_expor_fala", "exposicao_real"):
        if chave in entrega_clips:
            dados_clips[chave] = entrega_clips[chave]
    with open(pclips, "w", encoding="utf-8") as f:
        json.dump(dados_clips, f, ensure_ascii=False)
    print(f"CLIPS {pclips}", flush=True)
    efeitos = planejar_efeitos(
        clips_base, ctx["camadas"], float(seq["fps"]), letra, seed, estilo,
        efeitos_on=ctx.get("efeitos_on", False),
        permitidos=ctx.get("efeitos_permitidos") or [],
    )
    pefeitos = os.path.join(ctx["pasta"], f"RASCUNHO_{letra}_efeitos.json")
    with open(pefeitos, "w", encoding="utf-8") as f:
        json.dump(efeitos, f, ensure_ascii=False, indent=1)
    print(f"EFEITOS {pefeitos}", flush=True)
    resumo = {"opcao": letra, "rotulo": cfg["rotulo"], "estilo": estilo,
              "estrategia": estrategia, "seed": seed, "modo": modo}
    resumo.update(meta)
    resumo["balanco"] = balanco
    if fala_existente:
        resumo.update({
            "fala_existente": True,
            "emendas_cobertas": len(entrega_clips["emendas_obrigatorias"]),
            "exposicao_real": round(entrega_clips["exposicao_real"], 3),
        })
    if modo == "institucional" and ctx.get("falapool"):
        resumo["falas_texto"] = [str(t.get("texto") or "")[:200]
                                 for t in ctx["falapool"]]
    if plano:
        resumo["arco"] = plano.get("arco", "")
        resumo["lettering"] = len(plano.get("lettering") or [])
        resumo["generativo"] = True
        # lettering resolvido nos tempos do RASCUNHO -> plano_<letra>.json (texto.py --plano)
        letr = resolver_lettering(plano, pool, vtracks, float(seq["fps"]))
        if letr:
            pplan = os.path.join(ctx["pasta"], f"plano_{letra}.json")
            with open(pplan, "w", encoding="utf-8") as f:
                json.dump(letr, f, ensure_ascii=False, indent=1)
            print(f"PLANO {pplan}", flush=True)
            resumo["plano_json"] = os.path.basename(pplan)
            resumo["lettering_resolvido"] = len(letr)
    return resumo


# ---------------------------------------------------------------------------
# WP5f — três ordens, lista fechada (seleção / refs / pilhas) e balanço
# ---------------------------------------------------------------------------
def _resolver_ordem(args):
    """`--ordem ia|cronologica|minha`; `--cronologico` é sinônimo de cronologica."""
    ordem = str(getattr(args, "ordem", None) or "").strip().lower()
    if ordem in ORDENS_VALIDAS:
        return ordem
    if ordem:
        raise SystemExit("ERRO ordem «%s» desconhecida — as ordens são: %s"
                         % (ordem, ", ".join(ORDENS_VALIDAS)))
    return "cronologica" if getattr(args, "cronologico", False) else "ia"


def _parse_pilhas(texto):
    nomes = [n.strip().lower() for n in str(texto or "").replace(";", ",").split(",")
             if n.strip()]
    if not nomes:
        return None
    ruins = [n for n in nomes if n not in PILHAS_VALIDAS]
    if ruins:
        raise SystemExit(
            "Não reconheci «%s» como grupo de takes. Escolha Ouro, Variações, "
            "Dúvida ou Descartados." % ", ".join(ruins))
    return tuple(dict.fromkeys(nomes))


def _carregar_refs(caminho):
    """A FOTO da pool (lista fechada) que o painel tirou no clique."""
    if not caminho:
        return None
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            dados = json.load(arquivo)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("ERRO a foto da pool não pôde ser lida: %s" % str(exc))
    if isinstance(dados, dict):
        dados = dados.get("takes") or dados.get("clips") or dados.get("refs") or []
    if not isinstance(dados, list):
        raise SystemExit("ERRO a foto da pool precisa ser uma lista de takes")
    return [r for r in dados if isinstance(r, dict)]


def _stem(caminho):
    return os.path.splitext(os.path.basename(str(caminho or "").replace("\\", "/")))[0]


def _ident_take(t):
    return (_canon_path(t.get("orig")) or str(t.get("src") or "").lower(),
            round(float(t.get("in") or 0.0), 2), round(float(t.get("out") or 0.0), 2))


def _ordem_editor_de(t):
    try:
        return int(t.get("_ordem_editor"))
    except (TypeError, ValueError):
        return 10 ** 9


def _chave_hora(t):
    ts = t.get("timestamp_gravacao")
    try:
        return (0, float(ts)) if ts is not None else (1, 0.0)
    except (TypeError, ValueError):
        return (1, 0.0)


def _pool_das_refs(pool_total, refs, fonte_fechada):
    """Filtra o pool pela foto (mesmo contrato de livre.py::pool_de_job): refs v1
    `{src, in}` e v2 `{orig, inFrame}`. A ordem é a da foto; ref sem par é
    ANUNCIADA em `fora`, nunca derruba a montagem."""
    por_v1, por_orig = {}, {}
    for t in pool_total:
        por_v1.setdefault((str(t.get("src") or "").lower(),
                           round(float(t.get("in") or 0.0), 1)), t)
        chave_orig = _canon_path(t.get("orig"))
        if chave_orig:
            por_orig.setdefault(chave_orig, []).append(t)
    out, fora, vistos = [], [], set()
    for r in refs:
        achado = None
        try:
            versao = int(r.get("v", 1) or 1)
        except (TypeError, ValueError):
            versao = 1
        if versao == 2 and r.get("orig"):
            cands = por_orig.get(_canon_path(r.get("orig"))) or []
            try:
                in_frame = int(r.get("inFrame"))
            except (TypeError, ValueError):
                in_frame = None
            if cands and in_frame is not None:
                def _dist(t):
                    fps_t = float(t.get("fps_seq") or 30.0)
                    return abs(float(t.get("in") or 0.0) * fps_t - in_frame) / fps_t
                achado = min(cands, key=_dist)
                if _dist(achado) > 1.5:
                    achado = None
        if achado is None:
            # a ref pode vir com extensão (nome do arquivo do clipe): compara pelo tronco
            src = _stem(r.get("src") or r.get("orig")).lower()
            achado = por_v1.get((src, round(float(r.get("in") or 0.0), 1)))
            if achado is None:
                cands = [t for t in pool_total if str(t.get("src") or "").lower() == src]
                if cands and r.get("in") is not None:
                    ref_in = float(r.get("in") or 0.0)
                    # a ref pode trazer o inPoint do CLIPE (pool da seleção): o take
                    # cuja janela contém esse ponto é o take de onde o clipe saiu
                    dentro = [t for t in cands
                              if float(t.get("in") or 0.0) - 1e-3 <= ref_in
                              < float(t.get("out") or 0.0) + 1e-3]
                    if dentro:
                        achado = min(dentro, key=lambda t: float(t.get("out") or 0.0)
                                     - float(t.get("in") or 0.0))
                    else:
                        achado = min(cands, key=lambda t: abs(float(t.get("in") or 0.0) - ref_in))
                        if abs(float(achado.get("in") or 0.0) - ref_in) > 1.0:
                            achado = None
        if achado is None:
            fora.append(str(r.get("src") or _stem(r.get("orig")) or "?"))
            continue
        chave = _ident_take(achado)
        if chave in vistos:
            continue
        vistos.add(chave)
        take = dict(achado)
        take["_ordem_editor"] = len(out)
        out.append(take)
    fonte_fechada.update({"tipo": "refs", "fechada": True, "fora": fora, "pilhas": []})
    return out


def _pool_da_selecao_na_decupagem(timeline, pool_total, fontes_fala, fonte_fechada):
    """WP5f (F2): cada clipe SELECIONADO vira o take da decupagem que ele é —
    mesma mídia (original ou proxy) e maior sobreposição do trecho; reserva pelo
    nome do arquivo. A ordem é a da timeline (start, depois track). Clipe sem
    par fica de fora e é anunciado; sem par NENHUM, os clipes entram como estão
    (o caminho antigo) com aviso. Fala na seleção continua recusada."""
    clips = [c for c in (timeline.get("video") or [])
             if c.get("selecionado") and not c.get("desabilitado")]
    clips.sort(key=lambda c: (float(c.get("start") or 0.0), int(c.get("track") or 0)))
    if not clips:
        raise SystemExit("ERRO nenhum clipe selecionado na timeline")
    fontes = {ACERVO_SELECAO.normalizar_fonte(p) for p in (fontes_fala or set()) if p}
    for c in clips:
        if ACERVO_SELECAO.normalizar_fonte(c.get("path") or "") in fontes:
            raise SystemExit(
                "ERRO A seleção tem Fala. Use Montar ▸ Fala para colocar esse trecho; "
                "deixe apenas clipes de imagem selecionados para o Diretor.")
    por_midia, por_src = {}, {}
    for t in pool_total:
        for chave in (_canon_path(t.get("orig")), _canon_path(t.get("proxy"))):
            if chave:
                por_midia.setdefault(chave, []).append(t)
        por_src.setdefault(str(t.get("src") or "").lower(), []).append(t)
    out, fora, vistos = [], [], set()
    for c in clips:
        path = str(c.get("path") or "")
        ini = float(c.get("inPoint") or 0.0)
        dur = float(c.get("end") or 0.0) - float(c.get("start") or 0.0)
        fim = ini + max(0.0, dur)
        cands = por_midia.get(_canon_path(path)) or por_src.get(_stem(path).lower()) or []
        melhor, melhor_ov = None, 0.0
        for t in cands:
            ov = min(fim, float(t.get("out") or 0.0)) - max(ini, float(t.get("in") or 0.0))
            if ov > melhor_ov:
                melhor, melhor_ov = t, ov
        if melhor is None and cands:      # mesma mídia, trecho sem sobreposição: o mais perto
            melhor = min(cands, key=lambda t: abs(float(t.get("in") or 0.0) - ini))
        if melhor is None:
            fora.append(str(c.get("nome") or os.path.basename(path) or "?"))
            continue
        chave = _ident_take(melhor)
        if chave in vistos:
            continue
        vistos.add(chave)
        take = dict(melhor)
        take["_ordem_editor"] = len(out)
        out.append(take)
    fonte_fechada.update({"tipo": "selecao", "fechada": True, "fora": fora, "pilhas": []})
    if fora:
        print("AVISO ficaram de fora (não estão na decupagem): " + ", ".join(fora),
              flush=True)
    if not out:
        legado, res = pool_da_selecao(timeline, fontes_fala)
        for i, t in enumerate(legado):
            t["_ordem_editor"] = i
        fonte_fechada.update({"sem_decupagem": True, "fora": []})
        print("AVISO os clipes selecionados não estão na decupagem deste projeto; "
              "usei-os como estão (sem hora de gravação nem tags).", flush=True)
        return legado, res
    return out, {}


def _completar_com_pilhas(base, pool_total, pilhas, ordem):
    """WP5f (F6): as OUTRAS pilhas entram como reserva, atrás da lista fechada."""
    vistos = {_ident_take(t) for t in base}
    extras = [dict(t) for t in pool_total
              if t.get("pilha") in pilhas and _ident_take(t) not in vistos]
    if ordem == "minha":
        extras.sort(key=lambda t: (_chave_hora(t), _chave_num(t), str(t.get("src"))))
    for k, t in enumerate(extras):
        t["_ordem_editor"] = len(base) + k
        # reserva de verdade: atrás de QUALQUER take da lista fechada nas
        # curadorias por camada (montar_elenco / ordenar_pool ordenam por tier)
        t["tier"] = 10 + int(_TIER.get(t.get("pilha"), 0))
    return list(base) + extras


def _resumir_lista(pool, alvo, perfil):
    """«resumir para caber nos cortes»: escolhe QUAIS takes da lista fechada
    entram (1 por cena, maior nota), mantendo a ORDEM do editor."""
    try:
        alvo = int(alvo or 0)
    except (TypeError, ValueError):
        alvo = 0
    if alvo <= 0 or len(pool) <= alvo:
        return list(pool)
    cenas = agrupar_cenas(list(pool), gap_cena=int((perfil or {}).get("gap_cena", 2)))
    reps = [c[0] for c in cenas if c]
    reps.sort(key=lambda t: -float(t.get("score", 0.0) or 0.0))
    escolhidos = reps[:alvo]
    if len(escolhidos) < alvo:
        vistos = {_ident_take(t) for t in escolhidos}
        resto = sorted((t for t in pool if _ident_take(t) not in vistos),
                       key=lambda t: -float(t.get("score", 0.0) or 0.0))
        escolhidos += resto[:alvo - len(escolhidos)]
    escolhidos.sort(key=_ordem_editor_de)
    return escolhidos


def _vaos_das_camadas(camadas):
    total = 0
    for cam in camadas or []:
        cortes = M.cortes_da_camada(cam)
        if len(cortes) >= 2:
            total += len(cortes) - 1
    return total


def _indice_por_original(pool):
    indice = {}
    for t in pool or []:
        chave = _canon_path(t.get("orig"))
        if chave:
            indice.setdefault(chave, []).append(t)
    return indice


def _take_do_clip(clip, indice):
    cands = indice.get(_canon_path(clip.get("orig"))) or []
    if not cands:
        return None
    try:
        cin = float(clip.get("in") or 0.0)
    except (TypeError, ValueError):
        cin = 0.0
    dentro = [t for t in cands
              if float(t.get("in") or 0.0) - 1e-3 <= cin < float(t.get("out") or 0.0) + 1e-3]
    if dentro:
        return min(dentro, key=lambda t: float(t.get("out") or 0.0) - float(t.get("in") or 0.0))
    return min(cands, key=lambda t: abs(float(t.get("in") or 0.0) - cin))


def carimbar_pilha(clips, pool):
    """Aditivo e descritivo: cada clipe leva a pilha do take de onde saiu — é o
    que o forense lê para provar «só ouro»."""
    indice = _indice_por_original(pool)
    for clip in clips or []:
        if clip.get("pilha"):
            continue
        take = _take_do_clip(clip, indice)
        if take is not None and take.get("pilha"):
            clip["pilha"] = take.get("pilha")
    return clips


def _balanco(ctx, clips, pool, meta=None):
    """WP5f (F7): o que o painel diz em leigo — elenco, usados, sobra, vãos vazios,
    quem ficou de fora e a pilha de cada corte."""
    meta = meta or {}
    ff = ctx.get("fonte_fechada") or {}
    indice = _indice_por_original(pool)
    usados, hist = set(), {}
    for c in clips or []:
        take = _take_do_clip(c, indice)
        if take is not None:
            usados.add(_ident_take(take))
        else:
            usados.add(("clip", _canon_path(c.get("orig")), round(float(c.get("in") or 0.0), 2)))
        pilha = c.get("pilha") or (take.get("pilha") if take else None)
        if pilha:
            hist[pilha] = hist.get(pilha, 0) + 1
    vazios = meta.get("vaos_vazios") if isinstance(meta.get("vaos_vazios"), dict) else {}
    vaos_total = meta.get("vaos_total") or ctx.get("n_vaos") or None
    return {
        "fonte": {"tipo": ff.get("tipo") or "memoria", "pilhas": list(ff.get("pilhas") or []),
                  "fechada": bool(ff.get("fechada")),
                  "sem_decupagem": bool(ff.get("sem_decupagem"))},
        "ordem": ctx.get("ordem") or "ia",
        "elenco": len(pool or []),
        "elenco_bruto": int(ff.get("elenco_bruto") or len(pool or [])),
        "usados": len(usados),
        "sobra": max(0, len(pool or []) - len(usados)),
        "vaos_total": int(vaos_total) if vaos_total else None,
        "vaos_vazios": list(vazios.get("indices") or []),
        "vaos_vazios_texto": str(vazios.get("texto") or ""),
        "fora": list(ff.get("fora") or []),
        "completar_com": list(ff.get("completar_com") or []),
        "resumido": bool(ff.get("resumido")),
        "repetir": bool(ctx.get("repetir")),
        # a cobertura do fim da música também repete take e não passa pelos vãos:
        # sem contá-la, o painel dizia "sem repetir take" com o mesmo take 4 vezes
        "repetidos": int(meta.get("vaos_repetidos") or 0) + sum(
            1 for c in (clips or [])
            if str(c.get("take_id") or "").endswith("#cobertura-repetida")),
        "pilhas_usadas": hist,
    }


def _construir_contexto(args, vibe):
    ativas = [c for c in str(getattr(args, "camadas", "") or "").split(",") if c]
    camadas = escolher_camadas(vibe, args.multibpm, ativas=ativas)
    # A trilha da obra continua inteira no contexto; cada camada recebe uma
    # cópia rasa filtrada para a região da sua grade.
    base_vibe = str(getattr(args, "vibe", "") or "")
    trilha = carregar_trilha(
        vibe, (os.path.dirname(os.path.abspath(base_vibe)) if base_vibe else "."))
    if trilha:
        janelas = _janelas_das_camadas(camadas, float(trilha.get("dur_s") or 0.0))
        camadas = [dict(c, trilha=TL.fatia_da_trilha(trilha, j[0], j[1]))
                   for c, j in zip(camadas, janelas)]
        print(f"AVISO usando a trilha lida da timeline "
              f"({len(trilha.get('musicas') or [])} música(s), "
              f"{len(trilha.get('drops') or [])} virada(s))", flush=True)
    perfil = M.carregar_perfil(vibe, modo=args.modo)
    cpm = float(getattr(args, "cpm", 0) or 0)
    if cpm > 0:                       # slider do painel manda no alvo do styleDNA
        perfil["cortes_por_min"] = cpm
    corte = getattr(args, "corte", "") or ""
    if corte:                         # select do painel: onde a janela cai no take
        perfil["corte"] = {"meio": "source_mid"}.get(corte, corte)
    # WP5f (F5): repetir take só com o consentimento do editor (P12 do card)
    perfil["permitir_repeticao"] = bool(getattr(args, "repetir", 0))

    dec = vibe.get("decupagens") or {}
    ordem_pedida = _carregar_ordem_blocos(
        str(getattr(args, "blocos", "") or ""))
    ancoras_editor = _carregar_ancoras_editor(
        str(getattr(args, "ancora", "") or ""))
    # WP5f (F1–F3): a ordem, as pilhas e a foto da pool são pedidos do painel.
    ordem = _resolver_ordem(args)
    if ordem == "minha" and args.fonte != "selecao":
        print("AVISO a ordem «a minha» só existe quando a fonte é a sua seleção "
              "na timeline; montei com «a IA decide».", flush=True)
        ordem = "ia"
    pilhas_pedidas = _parse_pilhas(getattr(args, "pilhas", ""))
    completar_com = _parse_pilhas(getattr(args, "completar_com", "")) or ()
    refs = _carregar_refs(getattr(args, "refs", ""))
    fonte_fechada = {"tipo": "memoria", "pilhas": list(pilhas_pedidas or PILHAS_TRIO),
                     "fechada": False, "fora": [], "completar_com": list(completar_com),
                     "resumido": False, "sem_decupagem": False, "elenco_bruto": 0}
    movpool, movres, falapool, falares = [], {}, [], {}
    vads_fala = {}
    seq_mans = []
    escolhidos = []
    escolhidos_disponiveis = []

    tl = None
    if args.fonte == "selecao":
        if not args.timeline or not os.path.exists(args.timeline):
            raise SystemExit("ERRO --fonte selecao exige --timeline <timeline.json>")
        tl = json.load(open(args.timeline, encoding="utf-8"))
        if isinstance(tl.get("seq"), dict):
            seq_mans.append(tl["seq"])
    # WP5f (F2/F3): em QUALQUER fonte o material vem dos acervos da decupagem;
    # a seleção e a foto da pool só dizem QUAIS takes (lista fechada) entram.
    # acervos nomeados: o editor escolhe QUAIS conjuntos entram na montagem.
    # Sem --acervo, o ponteiro `decupagens.movimento` (o ativo) segue mandando
    # — é o que dá retrocompatibilidade com todo projeto que já existe.
    escolhidos = list(getattr(args, "acervo", None) or [])
    if ordem_pedida:
        escolhidos = ordem_pedida + [nome for nome in escolhidos
                                     if nome not in ordem_pedida]
    if escolhidos:
        mapa = vibe.get("acervos") if isinstance(vibe.get("acervos"), dict) else {}
        base = os.path.dirname(os.path.abspath(args.vibe)) or "."
        caminhos, escolhidos_disponiveis = _resolver_acervos_nomeados(
            escolhidos, mapa, base)
    else:
        mpath = dec.get("movimento")
        caminhos = [mpath] if mpath else []
    # camadas de qualidade: ouro manda; variação/dúvida = cauda de reserva
    # (montar_elenco separa por tier; a escassez desce sem repetir)
    pilhas_base = tuple(pilhas_pedidas or PILHAS_TRIO)
    if args.fonte == "selecao" or refs is not None:
        pilhas_carga = PILHAS_VALIDAS          # a lista fechada atravessa as pilhas
    else:
        pilhas_carga = tuple(dict.fromkeys(list(pilhas_base) + list(completar_com)))
    movpool, movres, _seqs = _pool_de_acervos(
        caminhos, nomes=escolhidos_disponiveis if escolhidos else None,
        pilhas=pilhas_carga)
    seq_mans.extend(_seqs)
    pool_total = list(movpool)
    if args.fonte == "selecao":
        movpool, res_extra = _pool_da_selecao_na_decupagem(
            tl, pool_total, _fontes_fala_do_projeto(vibe, args), fonte_fechada)
        movres = dict(movres)
        movres.update(res_extra)
    elif refs is not None:
        movpool = _pool_das_refs(pool_total, refs, fonte_fechada)
        if fonte_fechada["fora"]:
            print("AVISO takes da pool que não achei na decupagem: " +
                  ", ".join(fonte_fechada["fora"]), flush=True)
        if not movpool:
            raise SystemExit("ERRO nenhum take da pool foi encontrado na decupagem — "
                             "abra a pool na aba Takes e confira.")
    else:
        movpool = [t for t in pool_total if t.get("pilha") in pilhas_base]
        fonte_fechada.update({"tipo": "memoria", "fechada": bool(pilhas_pedidas),
                              "pilhas": list(pilhas_base)})
    fonte_fechada["elenco_bruto"] = len(movpool)
    if completar_com:
        movpool = _completar_com_pilhas(movpool, pool_total, completar_com, ordem)
    ponte_fala = bool(getattr(args, "roteiro_fala", "") or
                      getattr(args, "fala_existente", ""))
    if args.modo == "institucional" and ponte_fala:
        legado_fala_usado = False
        for caminho_movimento in (caminhos or [None]):
            movimento = None
            if caminho_movimento:
                try:
                    movimento = json.load(open(caminho_movimento, encoding="utf-8"))
                except Exception:
                    continue
            tem_fala_propria = isinstance(movimento, dict) and isinstance(
                ((movimento.get("anotacoes") or {}).get("fala")), dict)
            pasta_movimento = (os.path.dirname(caminho_movimento)
                                if caminho_movimento else
                                os.path.dirname(os.path.abspath(args.vibe)))
            fman = ACERVO_SELECAO.fala_do_acervo(
                movimento, pasta_movimento, dec,
                permitir_legado=not legado_fala_usado)
            if not isinstance(fman, dict):
                continue
            _enriquecer_orientacoes(fman)
            if not tem_fala_propria:
                legado_fala_usado = True
            pool, resolucoes = pool_fala(fman)
            falapool.extend(pool)
            falares.update(resolucoes)
            seq_mans.append(fman.get("sequencia"))
            pasta_fala = pasta_movimento
            if not tem_fala_propria and isinstance(dec.get("fala"), str):
                caminho_fala = dec["fala"]
                if not os.path.isabs(caminho_fala):
                    caminho_fala = os.path.join(pasta_fala, caminho_fala)
                pasta_fala = os.path.dirname(caminho_fala)
            vdir = os.path.join(pasta_fala, "analise_fala", "transcripts")
            for t in pool:
                vp = os.path.join(vdir, f"{t['src']}.vad.json")
                if t["src"] not in vads_fala and os.path.exists(vp):
                    try:
                        vads_fala[t["src"]] = json.load(open(vp, encoding="utf-8"))
                    except Exception:
                        pass

    if args.modo != "institucional" and not movpool:
        raise SystemExit("ERRO pool de movimento vazio (memória sem manifest/ouro)")

    motor_criativo = bool(getattr(args, "motor_criativo", 0))
    receita_criativa, receita_criativa_erro = (None, None)
    if motor_criativo:
        receita_criativa, receita_criativa_erro = _carregar_receita_criativa(
            str(getattr(args, "receita_criativa", "") or ""))

    dur_total = sum(_dur_bloco(c) for c in camadas) or 60.0
    receita_texto = getattr(args, "receita_texto", None)
    if movpool and receita_texto:
        try:
            with open(receita_texto, encoding="utf-8") as arquivo_receita:
                receita_confirmada = json.load(arquivo_receita)
            if not isinstance(receita_confirmada, dict):
                raise ValueError("receita confirmada inválida")
            movpool, avisos_assunto = adaptar_pool_assuntos(
                movpool, receita_confirmada.get("assuntos") or [], dur_total)
            for aviso_assunto in avisos_assunto:
                print("AVISO " + aviso_assunto, flush=True)
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as exc:
            raise SystemExit("ERRO receita por texto recusada: %s" % str(exc))

    # curadoria: elenco enxuto pro tamanho do vídeo. WP5f (F2): a seleção passa
    # pela MESMA curadoria do modo memória; só «a minha» ordem entra inteira —
    # até o editor pedir «resumir para caber nos cortes» (F7).
    n_vaos = _vaos_das_camadas(camadas)
    if movpool and ordem != "minha":
        # Criativo: o elenco é dimensionado pela densidade da RECEITA (o CPM do
        # perfil legado cortava o ouro curto e forçava a cauda cedo demais).
        alvo_elenco = _cpm_da_receita(receita_criativa)
        if ordem_pedida:
            movpool = montar_elenco_blocos(
                movpool, ordem_pedida, dur_total, perfil,
                alvo_cpm=alvo_elenco)
        else:
            movpool = montar_elenco(
                movpool, dur_total, perfil, alvo_cpm=alvo_elenco)
    elif movpool and ordem == "minha" and getattr(args, "resumir", 0):
        alvo_resumo = n_vaos or int(round(dur_total / 60.0 * float(
            _cpm_da_receita(receita_criativa) or perfil.get("cortes_por_min") or 41.0)))
        movpool = _resumir_lista(movpool, alvo_resumo, perfil)
        fonte_fechada["resumido"] = True
    if ordem == "minha":
        movpool = sorted(movpool, key=_ordem_editor_de)

    resolucoes = dict(movres)
    resolucoes.update(falares)
    orientacoes = {}
    for take in movpool + falapool:
        if take.get("orig") and isinstance(take.get("orientacao"), dict):
            orientacoes[take["orig"]] = dict(take["orientacao"])
    seq = _seq_formato(
        vibe,
        [s for s in seq_mans if isinstance(s, dict)],
        fps_timeline=getattr(args, "fps_timeline", 0),
    )
    try:
        fala_existente = carregar_fala_existente(
            getattr(args, "fala_existente", None))
    except (OSError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("ERRO fala selecionada recusada: %s" % str(exc))
    if fala_existente:
        seq["fps"] = float(fala_existente.get("fps") or seq["fps"])

    ordem_blocos, acervos_ausentes = BE.normalizar_ordem(
        ordem_pedida, escolhidos_disponiveis)
    if ordem_pedida and acervos_ausentes:
        print("AVISO acervo(s) removido(s) sairam da ordem: " +
              ", ".join(acervos_ausentes), flush=True)
    ordem_blocos, blocos_sem_material = _filtrar_blocos_com_material(
        ordem_blocos, movpool)
    if blocos_sem_material:
        print("AVISO bloco(s) sem takes aproveitaveis foram retirados: " +
              ", ".join(blocos_sem_material), flush=True)
    if args.modo == "institucional" and ordem_blocos:
        print("AVISO blocos por evento ainda nao se aplicam a montagem com fala; "
              "usei o modo misturado", flush=True)
        ordem_blocos = []

    return {
        "modo": args.modo, "camadas": camadas, "perfil": perfil, "seq": seq,
        "trilha": trilha,
        "pool": movpool, "falapool": falapool, "vads_fala": vads_fala,
        "resolucoes": resolucoes, "orientacoes": orientacoes,
        "pasta": args.pasta, "generativo": bool(args.generativo),
        "efeitos_on": bool(getattr(args, "efeitos", 0)),
        "efeitos_permitidos": [x for x in
                               str(getattr(args, "efeitos_permitidos", "") or "").split(",")
                               if x in _EFEITOS_FAMILIAS],
        "motor_criativo": motor_criativo,
        "receita_criativa": receita_criativa,
        "receita_criativa_erro": receita_criativa_erro,
        "ousadia_criativa": min(1.0, max(0.0, float(
            getattr(args, "ousadia_criativa", 0.5) or 0.5))),
        "roteiro_fala": getattr(args, "roteiro_fala", None),
        "fala_existente": fala_existente,
        "ajustes_legado_ativos": bool(cpm > 0 or corte or
                                       getattr(args, "narrativa", "arco") != "arco"),
        "cronologico": ordem == "cronologica",
        # WP5f
        "ordem": ordem,
        "ordem_fixa": ordem == "minha",
        "repetir": bool(getattr(args, "repetir", 0)),
        "fonte_fechada": fonte_fechada,
        "n_vaos": n_vaos,
        "blocos_evento": ordem_blocos,
        "ancoras_editor": ancoras_editor,
        "so_fills": False,
    }


def _planos_generativos(ctx, letras, modo):
    """1 plano por opção (varia o arco/ordem). Só chamado quando --generativo 1."""
    try:
        _key()
    except RuntimeError as e:
        raise SystemExit(
            "ERRO não consegui gerar a ideia com IA: %s. Não gerei outra ideia "
            "determinística no lugar." % str(e))
    planos = {}
    dur_total = float((ctx.get("trilha") or {}).get("dur_s") or 0.0)
    for L in letras:
        try:
            plano = plano_generativo(
                ctx["pool"], modo, camadas=ctx.get("camadas"),
                dur_total=dur_total)
            if not isinstance(plano, dict):
                raise RuntimeError("a IA não devolveu um plano válido")
            planos[L] = plano
        except Exception as e:
            raise SystemExit(
                "ERRO não consegui gerar a ideia %s com IA: %s. Não gerei outra "
                "ideia determinística no lugar." % (L, str(e)[:180]))
    return planos


def _caminho_absoluto(p):
    """os.path.isabs não reconhece "D:/..." fora do Windows, e acervo criado no
    Windows chega assim no Mac. No Windows as duas checagens dizem o mesmo."""
    return os.path.isabs(p) or (
        len(p) > 2 and p[0].isalpha() and p[1] == ":" and p[2] in "\\/")


def _normalizar_decupagens(dec, base):
    """Relativos da pasta auto-contida viram absolutos. Só mexe em STRING: campo
    estruturado (dict/lista) passa intacto — `str(dict)` viraria caminho e o dado
    se perderia em silêncio. Base no formato Windows ("C:\\...") é montada com
    ntpath pra sair igual em qualquer sistema (no Windows ntpath É o os.path)."""
    if not isinstance(dec, dict):
        return
    m = ntpath if "\\" in str(base) else os.path
    for k, v in list(dec.items()):
        if isinstance(v, str) and v and not _caminho_absoluto(v):
            dec[k] = m.normpath(m.join(base, v))


def _parse_regiao(texto):
    if not texto:
        return None
    ini, fim = (float(x) for x in str(texto).split(":", 1))
    if not fim > ini:
        raise ValueError("--regiao precisa de inicio:fim com fim > inicio")
    return (ini, fim)


def _carregar_ancoras_editor(caminho):
    if not caminho:
        return []
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            dados = json.load(arquivo)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("ERRO ancoras recusadas: %s" % str(exc))
    if not isinstance(dados, list):
        raise SystemExit("ERRO ancoras recusadas: o arquivo precisa conter uma lista")
    if not all(isinstance(item, dict) for item in dados):
        raise SystemExit("ERRO ancoras recusadas: cada ancora precisa ser um objeto")
    return dados


def _carregar_ordem_blocos(valor):
    """Aceita JSON sem ambiguidade; mantém o pipe legado para chamadas antigas."""
    texto = str(valor or "").strip()
    if not texto:
        return []
    if texto.startswith("["):
        try:
            dados = json.loads(texto)
        except (ValueError, json.JSONDecodeError) as exc:
            raise SystemExit("ERRO blocos recusados: JSON invalido: %s" % str(exc))
        if not isinstance(dados, list) or not all(isinstance(item, str) for item in dados):
            raise SystemExit("ERRO blocos recusados: informe uma lista JSON de nomes")
        return [item.strip() for item in dados if item.strip()]
    return [nome.strip() for nome in texto.split("|") if nome.strip()]


def _rodar_opcoes_ou_recusa_leigo(letras, cfgs, ctx):
    """Roda cada opção; se a cobertura ficar incompleta (pool sem material
    suficiente pra cobrir a duração-alvo sem repetir take), converte o
    CoberturaIncompleta técnico numa recusa leiga e orientativa. Sem isto a
    exceção subia crua até o main() e virava um traceback Python inteiro
    (arquivo, linha, "^^^^^^") na barra de status do painel — achado ao
    vivo, R4B: as 4 receitas do motor criativo (festa eletrônica, formatura,
    emocional, nicho) recusavam assim quando não havia trechos OURO distintos
    suficientes depois da curadoria específica da receita. O legado continua
    com um representante por arquivo; o opt-in criativo pode consumir outros
    sub-takes não sobrepostos do mesmo bruto, sem repetir o intervalo exato.
    O SystemExit mantém o diagnóstico leigo já calculado (onde e quanto
    falta) e soma o próximo passo prático."""
    resumos = []
    for L in letras:
        try:
            resumos.append(rodar_opcao(L, cfgs[L], ctx))
        except CoberturaIncompleta as exc:
            raise SystemExit(
                "ERRO %s Decupe mais material (aba Preparar) ou reduza a "
                "duração da grade e tente de novo." % str(exc))
    return resumos


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("vibe")
    ap.add_argument("pasta")
    ap.add_argument("--modo", choices=("batida", "institucional"), default="batida")
    ap.add_argument("--fonte", choices=("memoria", "selecao"), default="memoria")
    ap.add_argument("--acervo", action="append", default=None,
                    help="nome do acervo a usar; repita a flag pra montar com varios")
    ap.add_argument("--blocos", default="",
                    help="lista JSON dos acervos em blocos (pipe legado aceito)")
    ap.add_argument("--ancora", default="",
                    help="JSON opcional com takes escolhidos para os drops")
    ap.add_argument("--timeline", default=None)
    ap.add_argument("--fps-timeline", type=float, default=0,
                    help="fps real medido na sequência-alvo do Premiere")
    ap.add_argument("--camadas", default="",
                    help="ids (vírgula) das grades da sequência-alvo — o painel "
                         "manda; sem ele o modo regiao veria grades de outras sequências")
    ap.add_argument("--multibpm", default=None,
                    help="regiao | musica:<idCamada>")
    ap.add_argument("--regiao", default="",
                    help="inicio:fim em segundos — monta só esta janela")
    ap.add_argument("--excluir-usados", default="",
                    help="JSON [{orig,in,out}] de takes já usados fora da região")
    ap.add_argument("--opcoes", type=int, choices=(1, 3), default=1)
    ap.add_argument("--estilo", choices=("calmo", "padrao", "intenso"), default="padrao")
    ap.add_argument("--narrativa",
                    choices=("arco", "capitulos", "cronologia", "livre"),
                    default="arco",
                    help="eixo da montagem: arco energia | capitulos por tema | "
                         "cronologia pelo nº do arquivo | livre (LLM ordena)")
    ap.add_argument("--cronologico", action="store_true",
                    help="motor NOVO (Criativo): segue a ordem do evento (linha do "
                         "tempo de gravação); default desligado — sinônimo de "
                         "--ordem cronologica")
    # WP5f — três ordens, pilhas, foto da pool, completar, resumir, repetir
    ap.add_argument("--ordem", choices=ORDENS_VALIDAS, default=None,
                    help="ia (a receita decide) | cronologica (hora de gravação do "
                         "ORIGINAL) | minha (a ordem da sua seleção na timeline)")
    ap.add_argument("--pilhas", default="",
                    help="pilhas da decupagem que entram, separadas por vírgula "
                         "(ouro,variacao,duvida,descartado); vazio = ouro+variacao+duvida")
    ap.add_argument("--refs", default="",
                    help="JSON com a foto dos takes da pool (lista fechada)")
    ap.add_argument("--completar-com", default="",
                    help="pilhas que completam os vãos que a lista fechada não fechou")
    ap.add_argument("--resumir", type=int, choices=(0, 1), default=0,
                    help="na ordem «minha»: re-escolhe dentro da lista para caber nos cortes")
    ap.add_argument("--repetir", type=int, choices=(0, 1), default=0,
                    help="consentimento para repetir take quando faltar material (default 0)")
    ap.add_argument("--cpm", type=float, default=0,
                    help="alvo de cortes por minuto (0 = usa o do styleDNA)")
    ap.add_argument("--corte", choices=("inicio", "pico", "meio", "fim"), default="",
                    help="onde a janela do corte cai dentro do take (vazio = styleDNA)")
    ap.add_argument("--generativo", type=int, choices=(0, 1), default=0)
    ap.add_argument("--motor-criativo", type=int, choices=(0, 1), default=0,
                    help="opt-in do motor de partitura (default: 0/legado)")
    ap.add_argument("--receita-criativa", default="",
                    help="styledna JSON explicito; obrigatorio com --motor-criativo 1")
    ap.add_argument("--ousadia-criativa", type=float, default=0.5,
                    help="dial 0..1 do motor criativo")
    ap.add_argument("--efeitos", type=int, choices=(0, 1), default=0,
                    help="liga o planejamento opcional de efeitos (default: 0)")
    ap.add_argument("--efeitos-permitidos", default="",
                    help="whitelist: flash,bounce,glitch,flicker")
    ap.add_argument("--roteiro-fala", default="",
                    help="JSON opcional com a camada de fala desta montagem")
    ap.add_argument("--fala-existente", default="",
                    help="speechLayer pronta dos cortes de fala que ja estao na timeline")
    ap.add_argument("--receita-texto", default="",
                    help="receita fechada já confirmada pelo editor")
    ap.add_argument("--smoke-llm", action="store_true",
                    help="faz 1 chamada REAL curta ao LLM e imprime o plano (validador)")
    args = ap.parse_args()

    try:
        regiao = _parse_regiao(args.regiao)
    except (TypeError, ValueError) as exc:
        raise SystemExit("ERRO região recusada: %s" % str(exc))
    if regiao and not str(args.multibpm or "").startswith("musica:"):
        raise SystemExit("ERRO para montar só uma região, escolha a grade da música")

    vibe = carregar_vibe(args.vibe)
    # normaliza na borda: decupagens.* relativos (pasta auto-contida) viram
    # absolutos contra a pasta do projeto — _construir_contexto usa direto
    _base = os.path.dirname(os.path.abspath(args.vibe)) or "."
    # projeto antigo (só `decupagens.movimento`) ganha o mapa de acervos apontando
    # pro MESMO arquivo: não re-decupa, não renomeia, não move. Idempotente.
    # Roda ANTES do _normalizar_decupagens de propósito: depois dele o ponteiro já
    # é absoluto, e o mapa nasceria com caminho absoluto — a pasta de trabalho é
    # auto-contida e deixaria de sobreviver à cópia/adoção pra outro lugar.
    try:
        if ACV.migrar(_base, nome_projeto=(vibe.get("identidade") or {}).get("donoNome", "")):
            vibe = carregar_vibe(args.vibe)    # relê pra enxergar o mapa recém-criado
    except Exception as e:
        # montar NÃO pode falhar por causa da migração (o ponteiro `movimento`
        # sozinho já monta) — mas engolir calado esconderia disco cheio/só-leitura
        # e o mapa nunca apareceria, sem ninguém entender por quê. Avisa e segue.
        print(f"AVISO migração de acervos não rodou: {str(e)[:140]}", flush=True)
    _normalizar_decupagens(vibe.get("decupagens"), _base)
    if args.receita_criativa and not os.path.isabs(args.receita_criativa):
        args.receita_criativa = os.path.normpath(
            os.path.join(_base, args.receita_criativa))
    if args.roteiro_fala and not os.path.isabs(args.roteiro_fala):
        args.roteiro_fala = os.path.normpath(
            os.path.join(_base, args.roteiro_fala))
    if args.fala_existente and not os.path.isabs(args.fala_existente):
        args.fala_existente = os.path.normpath(
            os.path.join(_base, args.fala_existente))
    if args.receita_texto and not os.path.isabs(args.receita_texto):
        args.receita_texto = os.path.normpath(
            os.path.join(_base, args.receita_texto))
    if args.excluir_usados and not os.path.isabs(args.excluir_usados):
        args.excluir_usados = os.path.normpath(
            os.path.join(_base, args.excluir_usados))
    if args.ancora and not os.path.isabs(args.ancora):
        args.ancora = os.path.normpath(os.path.join(_base, args.ancora))
    if args.refs and not os.path.isabs(args.refs):
        args.refs = os.path.normpath(os.path.join(_base, args.refs))
    os.makedirs(args.pasta, exist_ok=True)
    ctx = _construir_contexto(args, vibe)

    if regiao:
        if not _regiao_bate_com_camada(regiao, ctx["camadas"][0]):
            raise SystemExit("ERRO a grade escolhida começa fora da região armada")
    if args.excluir_usados:
        try:
            with open(args.excluir_usados, encoding="utf-8") as arquivo_usados:
                usados = json.load(arquivo_usados)
            if not isinstance(usados, list):
                raise ValueError("o arquivo precisa conter uma lista")
            ctx["pool"] = _excluir_takes_usados(ctx["pool"], usados)
        except (OSError, TypeError, ValueError, KeyError,
                json.JSONDecodeError) as exc:
            raise SystemExit("ERRO lista de takes usados recusada: %s" % str(exc))

    # smoke test de conectividade do LLM (só o validador usa; imprime e sai)
    if args.smoke_llm:
        try:
            plano = plano_generativo(
                ctx["pool"], args.modo, camadas=ctx.get("camadas"),
                dur_total=float((ctx.get("trilha") or {}).get("dur_s") or 0.0))
            print("SMOKE_LLM " + json.dumps(plano, ensure_ascii=False), flush=True)
        except Exception as e:
            print(f"AVISO smoke-llm falhou: {str(e)[:200]}", flush=True)
        return

    if args.opcoes == 3:
        letras = ["A", "B", "C"]
        cfgs = {L: dict(OPCOES[L]) for L in letras}
    else:
        letras = ["A"]
        cfgs = {"A": {"estilo": args.estilo, "seed": 101,
                      "narrativa": args.narrativa,
                      "estrategia": args.narrativa,
                      "rotulo": args.estilo + " · " + args.narrativa}}

    if args.generativo:
        planos = _planos_generativos(ctx, letras, args.modo)
        if planos:
            ctx["plano_por_opcao"] = planos

    resumos = _rodar_opcoes_ou_recusa_leigo(letras, cfgs, ctx)

    resumo_final = {"modo": args.modo, "opcoes": resumos}
    if regiao:
        resumo_final["regiao"] = list(regiao)
    print("RESUMO " + json.dumps(resumo_final, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
