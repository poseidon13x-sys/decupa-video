"""Instala os looks do DECUPA.VIDEO dentro do Premiere, como presets do Lumetri.

Por que assim: um `.cube` novo NAO aparece no dropdown Criativo do Lumetri — o
Premiere so varre a lista de presets, nao as pastas de LUT do usuario
(testado nas tres em 07/08/2026). A unica rota que carrega um arquivo proprio e
`app.project.applyLumetriPreset(nome)`, e a lista de nomes sai de um unico
arquivo: o `Lumetri Presets.prfpset` da instalacao.

Entao cada `.cube` vira um preset com o CAMINHO do arquivo embutido, injetado
nesse XML. Um preset por LUT, nome `DECUPA.VIDEO - <arquivo>`. O molde e um
preset de fabrica com look (`molde_preset_lumetri.xml`): dele so trocamos nome, UID e o
caminho do LUT — as correcoes basicas que ele carrega junto sao zeradas depois,
no `grading.jsx`, na hora de aplicar.

QUAL ARQUIVO (medido ao vivo em 26/08/2026, Premiere 26.3.2 pt_BR — corrige o
que este modulo dizia antes):
  * O arquivo do USUARIO (`Documentos/Adobe/Premiere Pro/<versao>/Profile-<user>/
    Effect Presets and Custom Items.prfpset`) NAO alimenta
    `getAllLumetriPresetsList()`. Foram injetados os 3 presets nele, o Premiere
    foi fechado e reaberto (o arquivo continuou intacto, mtime preservado) e a
    lista voltou com 325 nomes e ZERO do DECUPA. Ele deixou de ser alvo: escrever
    ali era dizer "registrado" sem estar na lista.
  * O que funciona e o de FABRICA, por locale:
    `C:/Program Files/Adobe/Adobe Premiere Pro <ano>/LocalizedPresets/<locale>/
     Effect Presets/Lumetri Presets.prfpset` (24 MB). Provado em 07/08 e de novo
    em 26/08. Exige ELEVACAO: a ACL da pasta da `Usuarios:(RX)` e `(F)` so para
    Administradores.
  * ESSE arquivo e substituido quando o Premiere atualiza — foi o que aconteceu
    em 20/08/2026 (mtime novo, 0 presets do DECUPA, com os nossos backups ainda
    ao lado). E a raiz do "o look sempre some": nao e o plugin, e a atualizacao
    do Premiere. Por isso o painel reconfere a lista e se cura sozinho.

Regras de operacao:
  * Premiere FECHADO (a lista so e lida no startup; LUT novo = 1 reinicio).
  * Backup ao lado do arquivo antes da primeira escrita.
  * Idempotente: reinjetar remove os presets do DECUPA.VIDEO antes de recolocar.
  * Sem permissao de escrita, NAO tenta e nao mente: devolve `precisaElevacao`.

Uso:
    py -3.12 -m brain.cor.grading_presets --listar
    py -3.12 -m brain.cor.grading_presets --instalar [--locale pt_BR]
    py -3.12 -m brain.cor.grading_presets --desinstalar

`--json` troca a saida humana por um objeto unico no stdout:
`{ok, alvo, alvos, escreveu, precisaElevacao, erros}`. E como o PAINEL pergunta:
ele precisa saber se deu certo para escolher a frase que o editor le
("Registrei o look..." x "Preciso da sua permissao..."). Sem a flag a saida
continua letra por letra a de hoje -- `install-windows.ps1` depende dela.

`--saida <arquivo>` grava o MESMO JSON num arquivo. Existe porque a rodada
elevada nasce noutro console (`Start-Process -Verb RunAs`) e o stdout dela nao
volta para quem chamou; o arquivo e a unica ponte de resposta.

`--locale` escolhe quais arquivos de fabrica receber. O painel sabe o locale do
Premiere (`$.locale`) e manda; sem ele o padrao e pt_BR + en_US, porque cada
arquivo tem 24 MB e reescrever os dez presentes seria caro a toa.
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
PASTA_LUTS = RAIZ / "extension-vibe" / "assets" / "luts"
MOLDE = Path(__file__).resolve().parent / "molde_preset_lumetri.xml"

# faixa de ObjectIDs do molde e o valor do Look a forcar (o caminho e quem manda)
MOLDE_ID_INI = 1031
MOLDE_ID_FIM = 1132
MOLDE_NOME = "<Name>Fuji F125 Kodak 2395 (pela Adobe)</Name>"
PARAM_CAMINHO_ID = 5063 - 5031 + MOLDE_ID_INI  # o ArbVideoComponentParam do caminho
PARAM_LOOK_ID = 5065 - 5031 + MOLDE_ID_INI

PREFIXO = "DECUPA.VIDEO - "
# O XML do Premiere nao aceita comentario: um `<!-- -->` no meio derruba a leitura
# inteira da lista de looks (`getAllLumetriPresetsList` passa a lancar). Por isso a
# marca da instalacao mora num manifesto ao lado, nunca dentro do arquivo.
SUFIXO_MANIFESTO = ".vibe-manifest.json"
# A versao anterior do produto gravava as raizes num manifesto proprio. Maquina
# que ja passou por ela precisa que ESSAS raizes tambem saiam antes de reinjetar.
SUFIXO_MANIFESTO_LEGADO = ".video-manifest.json"
# O preset de fabrica que serviu de molde mora nesta pasta; o clone vai junto.
MOLDE_IRMAO = 1133
BIN_ANCORA = re.compile(r'(<Item Index="(\d+)" ObjectRef="1133"/>\s*\n)(\s*)(</Items>)')


LOCALES_PADRAO = ("pt_BR", "en_US")


def _locale_do_caminho(arq: Path) -> str:
    """<...>/LocalizedPresets/<locale>/Effect Presets/Lumetri Presets.prfpset"""
    return arq.parent.parent.name


def _pastas_premiere(locales: list[str] | None = None) -> list[Path]:
    """Os arquivos de FABRICA, por locale — os unicos que o Premiere le.

    O arquivo do usuario (`Effect Presets and Custom Items.prfpset`) saiu da
    lista em 26/08/2026: medido ao vivo, ele nao entra em
    `getAllLumetriPresetsList()`. Ver o cabecalho do modulo.
    """
    achados: list[Path] = []
    for base in (Path("C:/Program Files/Adobe"), Path("/Applications")):
        if not base.exists():
            continue
        for pasta in sorted(base.glob("*Premiere Pro*")):
            achados.extend(sorted(
                pasta.glob("LocalizedPresets/*/Effect Presets/Lumetri Presets.prfpset")))
            # macOS: os presets moram DENTRO do bundle .app (Contents/Resources);
            # medido num Mac em 17/08/2026 (en_US, pt_BR, ...).
            achados.extend(sorted(pasta.glob(
                "*.app/Contents/Resources/LocalizedPresets/*/Effect Presets/Lumetri Presets.prfpset")))
    if not achados:
        return achados
    pedidos = [x for x in (locales or LOCALES_PADRAO) if x]
    filtrados = [a for a in achados if _locale_do_caminho(a) in pedidos]
    # Maquina que nao tem nenhum dos locales pedidos (instalacao so em es_ES, por
    # exemplo) nao pode ficar sem look: cai para tudo que existe.
    return filtrados or achados


def _pasta_usuario_ignorada() -> list[Path]:
    """No-op explicito: onde o produto ESCREVIA e nao adiantava nada.

    Mantido como funcao (e nao como comentario solto) para quem for procurar
    `Effect Presets and Custom Items` neste arquivo achar a explicacao junto.
    """
    return []


def precisa_elevacao(alvo: Path) -> bool:
    """Da para escrever neste arquivo com os privilegios de agora?

    Abre em `r+b` e fecha: nao escreve um byte. Em `C:/Program Files` a ACL da
    `Usuarios:(RX)` e so Administradores tem `(F)` — medido em 26/08/2026 —,
    entao sem elevacao isto levanta PermissionError.
    """
    try:
        with open(alvo, "r+b"):
            return False
    except PermissionError:
        return True
    except OSError:
        return False


def _itens_por_tipo(conteudo: str) -> tuple[set[int], set[int]]:
    """Separa os ObjectIDs em PRESET (`TreeItem`) e PASTA (`BinTreeItem`)."""
    presets: set[int] = set()
    pastas: set[int] = set()
    for m in re.finditer(r'<(BinTreeItem|TreeItem) ObjectID="(\d+)"', conteudo):
        (pastas if m.group(1) == "BinTreeItem" else presets).add(int(m.group(2)))
    return presets, pastas


def _bin_dos_presets(conteudo: str):
    """A pasta que guarda PRESETS — nao a raiz da arvore.

    Medido em 26/08/2026 comparando o arquivo de fabrica que FUNCIONA (a injecao
    de 07/08: 328 looks na lista) com o que o registrador passou a produzir:

      * 07/08 pendurou as raizes em `BinTreeItem ObjectID=723`, "Rolos de filme",
        cujos itens sao TreeItem de preset (725, 827, 929, 1031, 1133) — os
        proprios presets Lumetri de fabrica. FUNCIONOU.
      * Depois, a busca semantica por `PresetsBin>1` passou a ganhar. Esse
        marcador esta no `BinTreeItem ObjectID=3`, "Predefinicoes", que e a RAIZ
        da arvore e so tem uma PASTA dentro (a 5, "Predefinicoes de Lumetri").
        A raiz do preset ficava solta na raiz: presente no arquivo, invisivel
        para `getAllLumetriPresetsList()`, e `applyLumetriPreset` devolvendo
        false. O bloco estava certo; o lugar e que estava errado.

    Entao a escolha passa a ser semantica de verdade: a pasta que ja lista mais
    PRESETS (e nao a que o Premiere marca como raiz).
    """
    presets, _pastas = _itens_por_tipo(conteudo)
    candidatos = list(re.finditer(r"<BinTreeItem\b.*?</BinTreeItem>", conteudo,
                                  flags=re.DOTALL))
    # 1) A CASA DO MOLDE. O bloco que injetamos e um clone do preset de fabrica
    #    "Fuji F125 Kodak 2395" (ObjectRef 1133 na arvore de fabrica). Botar o
    #    clone na mesma pasta dos irmaos e o que foi PROVADO em 07/08 e de novo
    #    no A/B de 26/08 — e deixa o arquivo byte-identico ao que carregou.
    for bin_match in candidatos:
        if re.search(r'<Item Index="\d+" ObjectRef="%d"/>' % MOLDE_IRMAO,
                     bin_match.group(0)):
            return bin_match
    # 2) Qualquer pasta que ja liste presets de verdade (arquivo de outro idioma
    #    ou de outra versao, onde a ancora do molde pode nao existir).
    melhor, quantos = None, 0
    for bin_match in candidatos:
        refs = [int(x) for x in re.findall(
            r'<Item Index="\d+" ObjectRef="(\d+)"/>', bin_match.group(0))]
        conta = sum(1 for r in refs if r in presets)
        if conta > quantos:
            melhor, quantos = bin_match, conta
    if melhor is not None:
        return melhor
    # 3) arquivo que ainda nao tem preset nenhum: a pasta marcada pelo Premiere
    for bin_match in candidatos:
        if "<HandlerEffects.EffectItemTree.PresetsBin>1" in bin_match.group(0):
            return bin_match
    return None


def _inserir_referencias(conteudo: str, raizes: list[int]) -> str:
    """Anexa as raizes na pasta que ja guarda os presets Lumetri de fabrica."""
    bin_match = _bin_dos_presets(conteudo)
    if bin_match is not None:
        bloco = bin_match.group(0)
        itens = re.search(
            r"(<Items\b[^>]*>\s*\n)(.*?)(^[ \t]*)(</Items>)",
            bloco, flags=re.DOTALL | re.MULTILINE)
        if itens:
            existentes = list(re.finditer(
                r'(?m)^([ \t]*)<Item Index="(\d+)" ObjectRef="\d+"/>', itens.group(2)))
            indice = max((int(item.group(2)) for item in existentes), default=-1)
            indent = existentes[-1].group(1) if existentes else itens.group(3) + "\t"
            refs = []
            for raiz in raizes:
                indice += 1
                refs.append(f'{indent}<Item Index="{indice}" ObjectRef="{raiz}"/>')
            corpo = itens.group(2)
            if corpo and not corpo.endswith("\n"):
                corpo += "\n"
            novo_itens = itens.group(1) + corpo + "\n".join(refs) + "\n" + \
                itens.group(3) + itens.group(4)
            novo_bloco = bloco[:itens.start()] + novo_itens + bloco[itens.end():]
            return conteudo[:bin_match.start()] + novo_bloco + conteudo[bin_match.end():]

    # Arquivo de fabrica legado: a ultima entrada conhecida e a 1133.
    m = BIN_ANCORA.search(conteudo)
    if not m:
        raise ValueError("nao achei o bin de looks no arquivo do Premiere")
    indice = int(m.group(2))
    refs = []
    for raiz in raizes:
        indice += 1
        refs.append(f'{m.group(3)}\t<Item Index="{indice}" ObjectRef="{raiz}"/>')
    novo_items = m.group(1) + "\n".join(refs) + "\n" + m.group(3) + m.group(4)
    return conteudo[:m.start()] + novo_items + conteudo[m.end():]


@dataclass
class Look:
    arquivo: Path

    @property
    def rotulo(self) -> str:
        return self.arquivo.stem

    @property
    def preset(self) -> str:
        return PREFIXO + self.rotulo


def looks(pasta: Path | None = None) -> list[Look]:
    pasta = pasta or PASTA_LUTS
    if not pasta.exists():
        return []
    return [Look(p) for p in sorted(pasta.glob("*.cube"))]


def caminho_base64(caminho: Path) -> str:
    """O Premiere guarda o caminho do look em UTF-16LE terminado em nulo."""
    return base64.b64encode(str(caminho).encode("utf-16-le") + b"\x00\x00").decode()


def _renumera(bloco: str, delta: int) -> str:
    # de tras pra frente: renumerar 1031 antes de 1132 embaralharia os IDs
    for vid in range(MOLDE_ID_FIM, MOLDE_ID_INI - 1, -1):
        bloco = bloco.replace(f'ObjectID="{vid}"', f'ObjectID="{vid + delta}"')
        bloco = bloco.replace(f'ObjectRef="{vid}"', f'ObjectRef="{vid + delta}"')
    return bloco


def _troca_em(bloco: str, tag: str, obj_id: int, antes: str, depois: str) -> str:
    ini = bloco.find(f'{tag} ObjectID="{obj_id}"')
    if ini < 0:
        raise ValueError(f"objeto {obj_id} nao achado no molde")
    fim = bloco.find(f"</{tag}>", ini)
    trecho = bloco[ini:fim]
    novo = trecho.replace(antes, depois)
    if novo == trecho:
        raise ValueError(f"nao achei o que trocar no objeto {obj_id}")
    return bloco[:ini] + novo + bloco[fim:]


def fabricar(look: Look, base_id: int, molde: str | None = None) -> str:
    """Monta o XML de um preset apontando para o `.cube` do look."""
    bloco = molde if molde is not None else MOLDE.read_text(encoding="utf-8")
    delta = base_id - MOLDE_ID_INI
    b64 = caminho_base64(look.arquivo)
    bloco = _troca_em(
        bloco, "ArbVideoComponentParam", PARAM_CAMINHO_ID,
        'Checksum="4294940310">/v4=<', f'Checksum="4294940310">{b64}<')
    bloco = _troca_em(
        bloco, "VideoComponentParam", PARAM_LOOK_ID,
        "<StartKeyframe>-91445760000000000,17,", "<StartKeyframe>-91445760000000000,1,")
    bloco = bloco.replace(MOLDE_NOME, f"<Name>{look.preset}</Name>")
    if f"<Name>{look.preset}</Name>" not in bloco:
        raise ValueError("nao achei o Name do molde para renomear")
    bloco, n = re.subn(r"(<MZ\.EffectPresets\.PresetUID>)[0-9a-f-]+(</MZ)",
                       rf"\g<1>{_uid(look)}\g<2>", bloco)
    if n != 1:
        raise ValueError(f"esperava 1 PresetUID no molde, achei {n}")
    return _renumera(bloco, delta)


def _uid(look: Look) -> str:
    """UID estavel derivado do nome — reinstalar nao muda a identidade do preset.
    So digito hexadecimal: o Premiere recusa qualquer outra coisa."""
    h = 0
    for ch in look.preset:
        h = (h * 131 + ord(ch)) & 0xFFFFFFFFFFFFFFFF
    s = f"{h:016x}"
    return f"{s[:8]}-{s[8:12]}-4{s[12:15]}-9{s[:3]}-{s[3:15]}"


def remover_do_xml(conteudo: str, raizes: list[int]) -> str:
    """Tira uma instalacao anterior: os blocos de cada raiz e a linha do bin."""
    for raiz in raizes:
        ini = conteudo.find(f'<TreeItem ObjectID="{raiz}"')
        if ini >= 0:
            fim = conteudo.find(f'<TreeItem ObjectID="{raiz + 1000}"', ini)
            if fim < 0:
                fim = conteudo.rfind("</PremiereData>")
            conteudo = conteudo[:ini] + conteudo[fim:]
        conteudo = re.sub(rf'\s*<Item Index="\d+" ObjectRef="{raiz}"/>', "", conteudo)
    return conteudo


def _manifesto(alvo: Path) -> Path:
    return alvo.with_suffix(alvo.suffix + SUFIXO_MANIFESTO)


def _manifesto_legado(alvo: Path) -> Path:
    return alvo.with_suffix(alvo.suffix + SUFIXO_MANIFESTO_LEGADO)


def _raizes_de(manifesto: Path) -> list[int]:
    if not manifesto.exists():
        return []
    try:
        return [int(x) for x in json.loads(manifesto.read_text(encoding="utf-8")).get("raizes", [])]
    except (ValueError, OSError):
        return []


def _raizes_instaladas(alvo: Path) -> list[int]:
    """As raizes do manifesto de hoje MAIS as da versao anterior do produto.

    Sem as antigas a remocao nao acontece, a ancora do bin nao volta (a
    instalacao antiga enfiou itens depois dela) e `instalar` morre sem conseguir
    escrever. Raiz que nao existe mais no XML e ignorada sozinha.
    """
    achadas: list[int] = []
    for manifesto in (_manifesto(alvo), _manifesto_legado(alvo)):
        for raiz in _raizes_de(manifesto):
            if raiz not in achadas:
                achadas.append(raiz)
    return achadas


def instalar(alvo: Path, itens: list[Look], molde: str | None = None,
             conteudo: str | None = None,
             raizes_antigas: list[int] | None = None) -> tuple[str, list[str], list[int]]:
    """Devolve (conteudo novo, nomes, raizes). Nao escreve em disco."""
    if conteudo is None:
        conteudo = _ler(alvo)
    conteudo = remover_do_xml(conteudo, raizes_antigas or _raizes_instaladas(alvo))
    ids = [int(x) for x in re.findall(r'Object(?:ID|Ref)="(\d+)"', conteudo)]
    proximo = max(ids) + 1000 if ids else 40000

    blocos: list[str] = []
    nomes: list[str] = []
    raizes: list[int] = []
    for look in itens:
        blocos.append(fabricar(look, proximo, molde))
        nomes.append(look.preset)
        raizes.append(proximo)
        proximo += 1000

    conteudo = _inserir_referencias(conteudo, raizes)
    corpo = "\n".join(blocos) + "\n"
    conteudo = conteudo.replace("</PremiereData>", corpo + "</PremiereData>", 1)
    return conteudo, nomes, raizes


def _ler(alvo: Path) -> str:
    with open(alvo, encoding="utf-8", newline="") as f:
        return f.read()


def _escrever(alvo: Path, conteudo: str) -> None:
    backup = alvo.with_suffix(alvo.suffix + ".vibe-backup")
    if not backup.exists():
        shutil.copy2(alvo, backup)
    with open(alvo, "w", encoding="utf-8", newline="") as f:
        f.write(conteudo)


ELEVACAO = 5   # exit code proprio: nao e erro, e permissao que falta


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Instala os looks do DECUPA.VIDEO no Premiere")
    p.add_argument("--listar", action="store_true", help="mostra o que seria instalado")
    p.add_argument("--instalar", action="store_true")
    p.add_argument("--desinstalar", action="store_true")
    p.add_argument("--pasta", type=Path, default=None, help="pasta de .cube (padrao: assets/luts)")
    p.add_argument("--locale", default="",
                   help="locales de fabrica a receber, separados por virgula (padrao: pt_BR,en_US)")
    p.add_argument("--json", action="store_true",
                   help="responde um objeto JSON no stdout (e como o painel pergunta)")
    p.add_argument("--saida", type=Path, default=None,
                   help="grava o mesmo JSON neste arquivo (unica resposta da rodada elevada)")
    args = p.parse_args(argv)

    itens = looks(args.pasta)
    pedidos = [x.strip() for x in str(args.locale or "").split(",") if x.strip()]
    alvos = _pastas_premiere(pedidos or None)

    def responder(ok: bool, escreveu: list[str], usados: list[Path],
                  erros: list[str], codigo: int, elevacao: bool = False) -> int:
        payload = {
            "ok": bool(ok),
            "alvo": str(alvos[0]) if alvos else "",
            "alvos": [str(a) for a in usados],
            "escreveu": escreveu,
            "precisaElevacao": bool(elevacao),
            "erros": erros,
        }
        texto = json.dumps(payload, ensure_ascii=False)
        if args.saida:
            try:
                args.saida.parent.mkdir(parents=True, exist_ok=True)
                args.saida.write_text(texto, encoding="utf-8")
            except OSError:
                pass          # a resposta no stdout continua valendo
        print(texto)
        return codigo

    if args.listar or not (args.instalar or args.desinstalar):
        if args.json:
            return responder(bool(alvos), [lk.preset for lk in itens], alvos,
                             [] if alvos else ["nenhuma instalacao do Premiere encontrada"],
                             0 if alvos else 2)
        print(f"looks em {args.pasta or PASTA_LUTS}:")
        for lk in itens:
            print(f"  {lk.preset}  <- {lk.arquivo.name}")
        print("instalacoes do Premiere:")
        for a in alvos:
            print(f"  {a}")
        return 0

    if not alvos:
        if args.json:
            return responder(False, [], [], ["nenhuma instalacao do Premiere encontrada"], 2)
        print("nenhuma instalacao do Premiere encontrada", file=sys.stderr)
        return 2
    if args.instalar and not itens:
        if args.json:
            return responder(False, [], [], ["nenhum arquivo de look (.cube) na pasta"], 4)
        print("nenhum arquivo de look (.cube) na pasta", file=sys.stderr)
        return 4

    # Confere a permissao ANTES de ler 24 MB por arquivo: sem isto o unico
    # sinal de "falta o UAC" seria um PermissionError no fim de uma leitura
    # cara -- e o painel precisa dessa resposta rapida para pedir a permissao
    # com a frase certa, em vez de piscar um erro tecnico.
    bloqueados = [a for a in alvos if precisa_elevacao(a)]
    if bloqueados and len(bloqueados) == len(alvos):
        motivo = "preciso de permissao de administrador para escrever em " +             str(bloqueados[0].parent)
        if args.json:
            return responder(False, [], [], [motivo], ELEVACAO, elevacao=True)
        print(motivo, file=sys.stderr)
        return ELEVACAO

    ok = 0
    feitos: list[str] = []
    usados: list[Path] = []
    erros: list[str] = []
    for alvo in alvos:
        if alvo in bloqueados:
            erros.append(f"{_locale_do_caminho(alvo)}: sem permissao de administrador")
            continue
        try:
            if args.desinstalar:
                _escrever(alvo, remover_do_xml(_ler(alvo), _raizes_instaladas(alvo)))
                _manifesto(alvo).unlink(missing_ok=True)
                if not args.json:
                    print(f"looks do DECUPA.VIDEO removidos de {_locale_do_caminho(alvo)}")
            else:
                conteudo, nomes, raizes = instalar(alvo, itens)
                _escrever(alvo, conteudo)
                _manifesto(alvo).write_text(
                    json.dumps({"raizes": raizes, "presets": nomes}, indent=2), encoding="utf-8")
                for nome in nomes:
                    if nome not in feitos:
                        feitos.append(nome)
                if not args.json:
                    print(f"{len(nomes)} looks instalados em {_locale_do_caminho(alvo)}")
            ok += 1
            usados.append(alvo)
            # so aqui, com o arquivo ja escrito e contado: falha no meio nao pode
            # apagar a unica pista de onde moram os presets da versao anterior
            _manifesto_legado(alvo).unlink(missing_ok=True)
        except (OSError, ValueError) as e:
            erros.append(f"{_locale_do_caminho(alvo)}: {e}")
            if not args.json:
                print(f"pulei {_locale_do_caminho(alvo)}: {e}", file=sys.stderr)
    if not ok:
        if args.json:
            return responder(False, [], [],
                             erros or ["nenhum arquivo do Premiere pode ser alterado"],
                             ELEVACAO if bloqueados else 3, elevacao=bool(bloqueados))
        print("nenhum arquivo do Premiere pode ser alterado", file=sys.stderr)
        return ELEVACAO if bloqueados else 3
    if args.json:
        return responder(True, feitos, usados, erros, 0)
    if not args.desinstalar:
        for lk in itens:
            print(f"  {lk.preset}")
    print("reinicie o Premiere para a lista de looks mudar")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
