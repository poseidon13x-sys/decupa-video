"""Reclassificacao de takes (aba TAKES do painel DECUPA.VIDEO).

Aplica mudancas de PILHA (ouro/variacao/duvida/lixo) escolhidas na UI:
  1) grava os overrides na memoria unica `vibe_projeto.json` (secao ADITIVA
     `curadoria.overrides`, last-wins por take = src+in);
  2) reaplica no `*_manifest.json` correspondente (regravando-o) — um take pode
     migrar de/para o `lixo[]`;
  3) opcional `--reorganizar`: regera o XML da sequencia DECUPADO com as 4 tracks
     (lixo/duvida/variacao/ouro) ja respeitando os overrides, REUSANDO o caminho do
     botao "Reorganizar" (reorganizar.montar_pilhas + decupar_ouro.gerar_xml).

Take novo e identificado por evento + original + frame. O formato antigo src + in
continua aceito apenas para o evento ativo.

stdout no padrao da casa: `PROGRESS k/n etapa`, `AVISO ...`, `XML <path>`,
`RESUMO {json}`.

Uso:
  py -3.12 brain/reclassificar.py --manifest C:\\...\\DECUPADO_OURO_manifest.json \
      --set "105_0001@12.3=ouro" --set "105_0002@4.0=lixo" \
      --reorganizar --saida C:\\...\\DECUPADO_OURO_RECLASS.xml --ordem tema
"""
import argparse
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from brain import decupar_ouro as D
from brain import reorganizar as reorg

PILHAS_VALIDAS = D.ORDEM_TRACKS   # ("lixo", "duvida", "variacao", "ouro")
_SET_RX = re.compile(r"^\s*(.+?)@\s*([0-9]+(?:\.[0-9]+)?)\s*[=:]\s*(\w+)\s*$")


def _p(k, n, etapa):
    print(f"PROGRESS {k}/{n} {etapa}", flush=True)


def _chave(src, in_v):
    return (src, round(float(in_v), 1))


def _norm_path(path):
    return str(path or "").replace("\\", "/").rstrip("/").lower()


def _eh_v2(o):
    return isinstance(o, dict) and str(o.get("v", 1) or 1) == "2"


def _chave_override(o):
    if _eh_v2(o):
        return ("v2", _norm_path(o.get("eventoId")), _norm_path(o.get("orig")),
                int(o.get("inFrame")))
    return ("v1",) + _chave(str(o["src"]), o["in"])


def _normalizar_override(o):
    if not isinstance(o, dict):
        return None
    if _eh_v2(o):
        if not all(k in o for k in ("eventoId", "orig", "inFrame", "pilha")):
            return None
        return {
            "v": 2,
            "eventoId": str(o["eventoId"]),
            "orig": str(o["orig"]).replace("\\", "/"),
            "inFrame": int(o["inFrame"]),
            "src": str(o.get("src", "")),
            "pilha": str(o["pilha"]).lower(),
        }
    if all(k in o for k in ("src", "in", "pilha")):
        return {"src": str(o["src"]), "in": float(o["in"]),
                "pilha": str(o["pilha"]).lower()}
    return None


def parse_set(s):
    """'src@12.3=ouro' | 'src@12.3:ouro' | 'src,12.3,ouro' -> {src,in,pilha} ou None."""
    m = _SET_RX.match(s)
    if m:
        return {"src": m.group(1).strip(), "in": float(m.group(2)), "pilha": m.group(3).lower()}
    parts = [x.strip() for x in s.split(",")]
    if len(parts) == 3:
        try:
            return {"src": parts[0], "in": float(parts[1]), "pilha": parts[2].lower()}
        except ValueError:
            pass
    print(f"AVISO --set malformado (use src@in=pilha): {s}", flush=True)
    return None


def carregar_overrides(sets, overrides_path=None, sets_json=None):
    """Junta flags legadas, JSON v2 estruturado e arquivo de overrides."""
    out = []
    for s in sets or []:
        o = parse_set(s)
        if o:
            out.append(o)
    for bruto in sets_json or []:
        try:
            o = _normalizar_override(json.loads(bruto))
        except (TypeError, ValueError, json.JSONDecodeError):
            o = None
        if o:
            out.append(o)
        else:
            print(f"AVISO --set-json malformado: {bruto}", flush=True)
    if overrides_path and os.path.exists(overrides_path):
        data = json.load(open(overrides_path, encoding="utf-8"))
        for o in (data or []):
            normalizado = _normalizar_override(o)
            if normalizado:
                out.append(normalizado)
    return out


def gravar_overrides(mem, overrides):
    """Merge dos overrides em mem['curadoria']['overrides'] (last-wins por take).
    Aditivo — nao toca nas outras chaves da memoria."""
    mem.setdefault("versao", 1)
    cur = mem.get("curadoria")
    if not isinstance(cur, dict):
        cur = mem["curadoria"] = {}
    lst = cur.get("overrides")
    if not isinstance(lst, list):
        lst = []
    idx, preservados = {}, []
    for o in lst:
        try:
            idx[_chave_override(o)] = o
        except (KeyError, TypeError, ValueError):
            preservados.append(o)
    ts = int(time.time())
    for o in overrides:
        normalizado = _normalizar_override(o)
        if not normalizado:
            preservados.append(o)
            continue
        salvo = dict(normalizado)
        if not _eh_v2(salvo):
            salvo["in"] = round(float(salvo["in"]), 3)
        salvo["ts"] = ts
        idx[_chave_override(salvo)] = salvo
    cur["overrides"] = preservados + list(idx.values())
    return mem


def _traducao_relinks(manifest):
    """Histórico de relinks do manifesto (acervo_relink.py): caminho antigo ->
    novo. O `orig` do override é IDENTIDADE gravada na memória de cada projeto;
    quando a mídia muda de lugar, o relink registra o de→para aqui e o override
    antigo continua casando — sem reescrever a memória de projeto nenhum."""
    tr = {}
    for r in (manifest.get("relinks") or []):
        de = _norm_path((r or {}).get("de"))
        para = str((r or {}).get("para") or "")
        if de and para:
            tr[de] = para
    return tr


def _seguir_relinks(orig_norm, tr):
    """Segue a corrente de relinks (D:→I:→J:) com guarda anti-ciclo."""
    visto = set()
    atual = orig_norm
    while atual in tr and atual not in visto:
        visto.add(atual)
        atual = _norm_path(tr[atual])
    return atual


def aplicar_overrides(manifest, overrides, evento_id=None):
    """Reaplica as pilhas no manifest. -> (novo_manifest, n_aplicados). Um take pode
    migrar entre takes[] e lixo[] (lixo = pilha 'lixo', sem carregar a chave pilha)."""
    if evento_id is None:
        ids = {str(o.get("eventoId")) for o in overrides if _eh_v2(o)}
        if len(ids) == 1:
            evento_id = next(iter(ids))
    evento_norm = _norm_path(evento_id)
    relinks = _traducao_relinks(manifest)
    ovr_v1 = {_chave(o["src"], o["in"]): o["pilha"]
              for o in overrides if not _eh_v2(o)}
    ovr_v2 = {(_norm_path(o["eventoId"]),
               _seguir_relinks(_norm_path(o["orig"]), relinks),
               int(o["inFrame"])): o["pilha"]
              for o in overrides if _eh_v2(o)}
    fps = float((manifest.get("sequencia") or {}).get("fps") or manifest.get("fps") or 30.0)
    originais = manifest.get("originais") or {}
    unif = []
    for t in manifest.get("takes", []):
        d = dict(t)
        d["pilha"] = t.get("pilha", "duvida")
        unif.append(d)
    for l in manifest.get("lixo", []):
        d = dict(l)
        d["pilha"] = "lixo"
        unif.append(d)
    n_ap = 0
    for d in unif:
        original = originais.get(d.get("src"), d.get("src", ""))
        k2 = (evento_norm, _norm_path(original), round(float(d["in"]) * fps))
        k1 = _chave(d["src"], d["in"])
        nova = ovr_v2.get(k2)
        if nova is None and not evento_norm:
            nova = ovr_v1.get(k1)
        if nova is not None and nova != d["pilha"]:
            d["pilha"] = nova
            n_ap += 1
    takes, lixo = [], []
    for d in unif:
        if d["pilha"] == "lixo":
            d.pop("pilha", None)           # lixo[] nao carrega pilha no schema
            lixo.append(d)
        else:
            takes.append(d)
    m = dict(manifest)
    m["takes"] = takes
    m["lixo"] = lixo
    return m, n_ap


def seq_nome_reclass(manifest_path=None):
    """Nome da SEQUENCIA de reclassificacao, derivado do manifesto — do mesmo
    jeito que o main() deriva o caminho de saida.

    'ACERVO_formatura_manifest.json' -> 'ACERVO_formatura_RECLASS'
    'DECUPADO_OURO_manifest.json'    -> 'DECUPADO_OURO_RECLASS' (legado, igual)

    Nome fixo aqui punha DUAS sequencias homonimas no projeto quando o editor
    reclassificava dois acervos: o arquivo saia certo (ACERVO_a_RECLASS.xml,
    ACERVO_b_RECLASS.xml) mas a timeline dentro dos dois se chamava
    DECUPADO_OURO_RECLASS, e nao dava pra saber qual era qual no Premiere.

    A derivacao virou compartilhada (D.seq_nome_de) porque o mesmo defeito estava
    no botao Reorganizar e vai valer pra regeracao do XML da biblioteca."""
    return D.seq_nome_de(manifest_path, "_RECLASS")


def reorganizar_xml(manifest, saida, ordem="cronologica", manifest_path=None):
    """Regera o XML 4-tracks respeitando as pilhas atuais do manifest, reusando o
    caminho do botao Reorganizar (reorganizar.montar_pilhas + D.gerar_xml)."""
    D.SEQ.update(manifest.get("sequencia") or {})
    pilhas, cronologico = reorg.montar_pilhas(manifest, ordem)
    xml = D.gerar_xml(pilhas, manifest.get("resolucoes") or {},
                      seq_nome=seq_nome_reclass(manifest_path),
                      ordenar_cronologico=cronologico,
                      seq=manifest.get("sequencia") or None,
                      orientacoes=manifest.get("orientacoes") or None)
    with open(saida, "w", encoding="utf-8") as f:
        f.write(xml)
    return saida


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--memoria", default=None, help="vibe_projeto.json (default: ao lado do manifest)")
    ap.add_argument("--set", action="append", default=[], dest="sets",
                    help="src@in=pilha (repetivel)")
    ap.add_argument("--set-json", action="append", default=[], dest="sets_json",
                    help="JSON v2 {eventoId,orig,inFrame,pilha} (repetivel)")
    ap.add_argument("--overrides", default=None, help="JSON [{src,in,pilha}] alternativo")
    ap.add_argument("--reorganizar", action="store_true", help="regera o XML 4-tracks")
    ap.add_argument("--saida", default=None)
    ap.add_argument("--ordem", choices=("cronologica", "tema"), default="cronologica")
    args = ap.parse_args()

    manifest = json.load(open(args.manifest, encoding="utf-8"))
    brutos = carregar_overrides(args.sets, args.overrides, args.sets_json)
    validos, invalidos = [], []
    for o in brutos:
        if o["pilha"] in PILHAS_VALIDAS:
            validos.append(o)
        else:
            invalidos.append(o)
            alvo = o.get("orig") or (str(o.get("src", "")) + "@" + str(o.get("in", "")))
            print(f"AVISO pilha invalida '{o['pilha']}' "
                  f"(use {'/'.join(PILHAS_VALIDAS)}) — ignorado: {alvo}", flush=True)

    n = len(validos) + (1 if args.reorganizar else 0)
    k = 0

    # 1) memoria (secao aditiva curadoria.overrides)
    mempath = args.memoria or os.path.join(
        os.path.dirname(os.path.abspath(args.manifest)), "vibe_projeto.json")
    if validos:
        try:
            mem = json.load(open(mempath, encoding="utf-8")) if os.path.exists(mempath) else {}
        except Exception:
            mem = {}
        gravar_overrides(mem, validos)
        json.dump(mem, open(mempath, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    # 2) reaplica no manifest e regrava
    evento_id = next((o.get("eventoId") for o in validos if _eh_v2(o)), None)
    novo, n_ap = aplicar_overrides(manifest, validos, evento_id=evento_id)
    for o in validos:
        k += 1
        _p(k, n, "reclassificando")
    json.dump(novo, open(args.manifest, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    xml_path = None
    if args.reorganizar:
        saida = args.saida or (
            os.path.splitext(args.manifest)[0].replace("_manifest", "") + "_RECLASS.xml")
        reorganizar_xml(novo, saida, args.ordem, manifest_path=args.manifest)
        k += 1
        _p(k, n, "reorganizando")
        xml_path = saida
        print("XML " + xml_path, flush=True)

    resumo = {p: sum(1 for t in novo.get("takes", []) if t.get("pilha") == p)
              for p in ("ouro", "variacao", "duvida")}
    resumo["lixo"] = len(novo.get("lixo", []))
    resumo["overrides_aplicados"] = n_ap
    resumo["overrides_invalidos"] = len(invalidos)
    if xml_path:
        resumo["xml"] = xml_path
    print("RESUMO " + json.dumps(resumo), flush=True)


if __name__ == "__main__":
    main()
