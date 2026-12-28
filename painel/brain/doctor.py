# -*- coding: utf-8 -*-
"""DECUPA.VIDEO — conferência da instalação.

Pra que serve: quando alguma coisa não funciona na máquina, hoje a descoberta é
por tentativa e erro. Este comando confere TUDO de uma vez e, em cada falha, diz
o que fazer — em português claro.

    py -3.12 -m brain.doctor
    py -3.12 -m brain.doctor --raiz "C:/caminho/do/projeto"

Ele NÃO conserta e NÃO instala nada: só olha e conta. Código de saída 0 quando
não há nada travando; 1 quando há (dá pra usar em script).

REGRA DE OURO — chaves de IA: este arquivo nunca carrega, nunca guarda e nunca
imprime o VALOR de uma chave. A leitura do `.env` já devolve só presença,
tamanho e se o começo tem a cara certa. O valor morre dentro de `ler_env`.

Como está montado (é o que deixa testar sem depender da máquina):
  - COLETA  (`_checar_*`) toca o sistema — PATH, registro, disco;
  - JULGAMENTO (`julgar_*`) é PURO: recebe fatos, devolve item;
  - FORMATAÇÃO (`formatar`, `codigo_saida`) é pura também.
Qualquer checagem que estoure vira um item "não consegui conferir isto (motivo)".
Um diagnóstico que quebra no meio não serve pra nada.
"""
import hashlib
import json
import os
import subprocess
import sys

try:
    from brain.util.ffmpeg import resolver_ffmpeg, resolver_ffprobe
except ImportError:                  # rodando com brain/ como raiz do sys.path
    try:
        from util.ffmpeg import resolver_ffmpeg, resolver_ffprobe
    except ImportError:              # carregado avulso: nome puro, como antes
        def resolver_ffmpeg():
            return "ffmpeg"
        def resolver_ffprobe():
            return "ffprobe"

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

OK = "ok"
AVISO = "aviso"
ERRO = "erro"
INCERTO = "incerto"

MARCA = {OK: "[ok]", AVISO: "[!] ", ERRO: "[x] ", INCERTO: "[?] "}

EXT_ID = "video.decupa.premiere"

# Bibliotecas que o cérebro REALMENTE importa fora da fala por IA
# (varredura dos imports de brain/ + brain/requirements.txt). (módulo, pacote)
PACOTES = [("cv2", "opencv-python"), ("numpy", "numpy"),
           ("scenedetect", "scenedetect"), ("certifi", "certifi")]

# Lista canônica das chaves — a mesma de extension-vibe/js/v4/ajustes.js
# (CHAVES) e do .env.exemplo. Não inventar chave aqui.
# `DECUPA_FALA_NUVEM=1` (no .env) NÃO é chave: é o consentimento para a fala ir
# para a ElevenLabs no modo «auto» (brain/narrativa/asr.py); o
# falas/config.json do projeto (nuvemConsentida) vale mais que ele.
CHAVES = [
    {"env": "OPENROUTER_API_KEY", "rotulo": "Chave OpenRouter",
     "obrigatoria": True, "prefixo": "sk-or-",
     "para_que": "o cérebro de IA — Diretor, Narrativa e visão dos takes",
     "onde": "https://openrouter.ai/keys"},
    {"env": "OPENROUTER_GEN_API_KEY", "rotulo": "Chave OpenRouter (geração de vídeo)",
     "obrigatoria": False, "prefixo": "sk-or-",
     "para_que": "só o GEN, que gera vídeo (gasto separado do Diretor)",
     "onde": "https://openrouter.ai/keys"},
    {"env": "ELEVENLABS_API_KEY", "rotulo": "Chave ElevenLabs",
     "obrigatoria": False, "prefixo": "",
     "para_que": "transcrição de fala na nuvem e narração",
     "onde": "https://elevenlabs.io"},
    {"env": "HF_TOKEN", "rotulo": "Token HuggingFace",
     "obrigatoria": False, "prefixo": "hf_",
     "para_que": "só separar quem fala na transcrição",
     "onde": "https://huggingface.co/settings/tokens"},
]

_MANUAL = "veja o passo a passo em INSTALAR.md"


def item(nome, estado, achado, saida=""):
    """Uma linha do diagnóstico: o que é, como está, o que se viu e o que fazer."""
    return {"nome": nome, "estado": estado, "achado": achado, "saida": saida}


# ===================================================================
#  JULGAMENTO — puro: entra fato, sai item. Nada aqui toca o sistema.
# ===================================================================

def julgar_python(fatos):
    if fatos.get("erro"):
        return item("Python 3.12", INCERTO,
                    "não consegui conferir isto (%s)" % fatos["erro"])
    versao = fatos.get("versao") or "?"
    if versao.startswith("3.12."):
        return item("Python 3.12", OK, "encontrado: %s" % versao)
    return item(
        "Python 3.12", ERRO,
        "a casa roda no Python 3.12 e este aqui é o %s" % versao,
        "instale o Python 3.12 (marque 'Add python.exe to PATH') e rode os "
        "comandos com  py -3.12  na frente. " + _MANUAL)


def julgar_pacotes(fatos):
    faltando, presentes = [], []
    for modulo, pacote in PACOTES:
        info = fatos.get(modulo) or {}
        if info.get("ok"):
            presentes.append("%s %s" % (pacote, info.get("versao") or "?"))
        else:
            faltando.append(pacote)
    if not faltando:
        return item("Bibliotecas de vídeo do cérebro", OK, ", ".join(presentes))
    return item(
        "Bibliotecas de vídeo do cérebro", ERRO,
        "falta instalar: %s" % ", ".join(faltando),
        'rode:  py -3.12 -m pip install -r "%s"'
        % os.path.join("<pasta do projeto>", "brain", "requirements.txt"))


def julgar_programa(nome, fatos):
    if fatos.get("erro"):
        return item(nome, INCERTO, "não consegui conferir isto (%s)" % fatos["erro"])
    if fatos.get("achado"):
        onde = fatos.get("caminho") or ""
        achado = "versão %s" % (fatos.get("versao") or "?")
        if onde:
            achado += "  (%s)" % onde
        return item(nome, OK, achado)
    return item(
        nome, ERRO, "não encontrado no PATH",
        "instale o ffmpeg (o ffprobe vem junto) e ponha a pasta 'bin' dele no "
        "PATH. Windows: https://www.gyan.dev/ffmpeg/builds  ·  Mac: "
        "brew install ffmpeg. Depois feche e reabra o terminal.")


def julgar_chaves(fatos):
    caminho = fatos.get("caminho") or ".env"
    if not fatos.get("existe"):
        return [item(
            "Arquivo de chaves (.env)", AVISO,
            "não existe em %s — opcional, só os recursos de IA usam" % caminho,
            "se quiser IA, copie o .env.exemplo da pasta do projeto para .env e cole suas "
            "chaves — ou use o painel: engrenagem > Chaves. Se você já tem um "
            ".env numa outra cópia do projeto, copie aquele arquivo pra cá.")]
    itens = [item("Arquivo de chaves (.env)", OK, caminho)]
    for c in CHAVES:
        f = (fatos.get("chaves") or {}).get(c["env"]) or {}
        obrig = c["obrigatoria"]
        if not f.get("presente"):
            if obrig:
                itens.append(item(
                    c["rotulo"], AVISO,
                    "está vazia — opcional; sem ela só a parte de IA fica desligada",
                    "pegue a chave em %s e cole no painel (engrenagem > Chaves) "
                    "ou na linha %s= do arquivo %s"
                    % (c["onde"], c["env"], caminho)))
            else:
                itens.append(item(
                    c["rotulo"], AVISO,
                    "está vazia — opcional, %s" % c["para_que"],
                    "só precisa preencher se for usar isso; pegue em %s. "
                    "Nada mais fica travado por causa dela." % c["onde"]))
            continue
        tam = f.get("tamanho") or 0
        if f.get("prefixo_ok") is False:
            itens.append(item(
                c["rotulo"], AVISO,
                "preenchida (%d caracteres), mas não tem a cara de uma chave "
                "de %s" % (tam, c["rotulo"].replace("Chave ", "")
                           .replace("Token ", "")),
                "confira se copiou a chave inteira: ela deveria começar com "
                "%s. Pegue de novo em %s." % (c["prefixo"], c["onde"])))
        else:
            itens.append(item(c["rotulo"], OK,
                              "preenchida (%d caracteres)" % tam))
    return itens


def _barra(caminho):
    """Caminho com barra normal — o config.json do painel exige assim."""
    return (caminho or "").replace("\\", "/")


def julgar_painel(fatos):
    if fatos.get("erro"):
        return [item("Painel instalado no Premiere", INCERTO,
                     "não consegui conferir isto (%s)" % fatos["erro"])]
    pasta = fatos.get("pasta") or "?"
    if not fatos.get("existe"):
        return [item(
            "Painel instalado no Premiere", ERRO,
            "não achei o painel em %s" % pasta,
            "copie o painel como o INSTALAR.md explica e reabra o Premiere.")]
    itens = [item("Painel instalado no Premiere", OK, pasta)]

    if fatos.get("erro_config"):
        itens.append(item(
            "Pasta de trabalho que o painel usa", ERRO,
            "não consegui ler o config.json do painel (%s)" % fatos["erro_config"],
            "dentro de %s, o arquivo config.json tem que ser exatamente:  "
            '{ "projectRoot": "C:/caminho/do/projeto" }  (barras normais /). '
            % _barra(pasta) + _MANUAL))
        return itens

    raiz_painel = fatos.get("project_root")
    atual = fatos.get("raiz_atual") or ""
    if not raiz_painel:
        itens.append(item(
            "Pasta de trabalho que o painel usa", ERRO,
            "o config.json do painel não diz qual pasta usar",
            'crie/edite %s com:  { "projectRoot": "%s" }  '
            "(barras normais /)" % (_barra(pasta) + "/config.json", _barra(atual))))
    elif not fatos.get("project_root_existe"):
        itens.append(item(
            "Pasta de trabalho que o painel usa", ERRO,
            "o painel aponta pra %s, e essa pasta não existe" % raiz_painel,
            'corrija %s para  { "projectRoot": "%s" }  '
            "(barras normais /) e reabra o Premiere"
            % (_barra(pasta) + "/config.json", _barra(atual))))
    elif _mesma_pasta(raiz_painel, atual):
        itens.append(item("Pasta de trabalho que o painel usa", OK, raiz_painel))
    else:
        itens.append(item(
            "Pasta de trabalho que o painel usa", AVISO,
            "ATENÇÃO: o painel usa %s, e esta conferência foi feita em %s — "
            "são pastas DIFERENTES" % (raiz_painel, atual),
            "o painel lê o cérebro, os scripts e as chaves (.env) daquela outra "
            "pasta, então testar aqui não prova nada sobre o que ele faz. "
            "Se a pasta certa é esta, corrija %s para "
            '{ "projectRoot": "%s" } e reabra o Premiere.'
            % (_barra(pasta) + "/config.json", _barra(atual))))
    return itens


def _faixa_csxs(nomes):
    """De CSXS.5 a CSXS.22 vira uma faixa — parede de texto não ajuda ninguém."""
    def num(n):
        try:
            return int(n.split(".", 1)[1])
        except Exception:
            return 0
    ordenados = sorted(nomes, key=num)
    if len(ordenados) <= 4:
        return ", ".join(ordenados)
    return "%d versões, de %s até %s" % (len(ordenados), ordenados[0], ordenados[-1])


def julgar_debug_mode(fatos):
    if fatos.get("erro"):
        return item("Modo de desenvolvedor do Premiere", INCERTO,
                    "não consegui conferir isto (%s)" % fatos["erro"])
    if not fatos.get("suportado"):
        return item(
            "Modo de desenvolvedor do Premiere", INCERTO,
            "não consegui conferir isto (só sei ler o registro no Windows; "
            "no Mac confira com: defaults read com.adobe.CSXS.11 PlayerDebugMode)")
    ligadas = fatos.get("ligadas") or []
    if ligadas:
        return item("Modo de desenvolvedor do Premiere", OK,
                    "ligado em %s" % _faixa_csxs(ligadas))
    return item(
        "Modo de desenvolvedor do Premiere", ERRO,
        "desligado — sem ele o Premiere se recusa a abrir o painel",
        "abra o Prompt de Comando e rode (uma linha por versão):  "
        "reg add HKCU\\Software\\Adobe\\CSXS.11 /v PlayerDebugMode /t REG_SZ /d 1 /f  "
        "e  reg add HKCU\\Software\\Adobe\\CSXS.12 /v PlayerDebugMode /t REG_SZ "
        "/d 1 /f  — depois feche e reabra o Premiere.")


def julgar_debug(fatos):
    if fatos.get("erro"):
        return item("Depurador do painel (.debug)", INCERTO,
                    "não consegui conferir isto (%s)" % fatos["erro"])
    if fatos.get("existe"):
        portas = fatos.get("portas") or []
        return item("Depurador do painel (.debug)", OK,
                    "instalado, porta %s" % (", ".join(portas) or "não declarada"))
    return item(
        "Depurador do painel (.debug)", AVISO,
        "não instalado — o painel funciona igual, só não dá pra espiar por dentro",
        "só precisa disto pra investigar problema: copie o arquivo .debug da "
        "pasta extension-vibe do projeto pra dentro da pasta do painel instalado.")


def _texto_narrativa(fatos):
    """"instalada em <caminho>" mais o que o motor de fato respondeu.

    Até o wp7d, "instalada" queria dizer só que o python.exe existia no
    disco. Quando o diagnóstico (brain/narrativa/diagnostico.py) responde a
    tempo, a linha passa a dizer a verdade: qual torch e se roda em CPU ou
    GPU. Sem promessa: a wheel de torch do lock é CPU-only, então aqui vai
    dar CPU até o WP8 trocar a build.
    """
    texto = "instalada em %s" % fatos.get("caminho")
    motor = fatos.get("motor") or {}
    if not isinstance(motor, dict):
        return texto
    if motor.get("torch"):
        texto += " · torch %s · %s" % (motor["torch"],
                                       "GPU" if motor.get("cuda") else "CPU")
    if not motor.get("ok") and motor.get("motivo"):
        texto += " — %s" % motor["motivo"]
    return texto


def julgar_narrativa(fatos):
    if fatos.get("erro"):
        return item("Fala por IA (transcrição)", INCERTO,
                    "não consegui conferir isto (%s)" % fatos["erro"])
    if fatos.get("existe"):
        return item("Fala por IA (transcrição)", OK,
                    _texto_narrativa(fatos))
    return item(
        "Fala por IA (transcrição)", AVISO,
        "não instalada — opcional, só afeta depoimento/entrevista "
        "(transcrever e separar quem fala)",
        "se for usar fala, siga «Transcrição de fala» no INSTALAR.md. "
        "É pesado, vários GB. "
        "Todo o resto funciona sem isso.")


# ===================================================================
#  FORMATAÇÃO — pura
# ===================================================================

def codigo_saida(itens):
    """0 quando nada trava o trabalho; 1 quando tem bloqueador."""
    return 1 if any(i["estado"] == ERRO for i in itens) else 0


def _plural(n, um, muitos):
    return um if n == 1 else muitos


def resumo(itens):
    e = sum(1 for i in itens if i["estado"] == ERRO)
    a = sum(1 for i in itens if i["estado"] == AVISO)
    d = sum(1 for i in itens if i["estado"] == INCERTO)
    partes = []
    if e:
        partes.append("%d %s que %s o trabalho" % (
            e, _plural(e, "problema", "problemas"), _plural(e, "trava", "travam")))
    if a:
        partes.append("%d %s (não trava nada)" % (
            a, _plural(a, "aviso", "avisos")))
    if d:
        partes.append("%d %s conferir" % (
            d, _plural(d, "que não consegui", "que não consegui")))
    if not partes:
        return "Resumo: tudo pronto pra trabalhar."
    cabeca = "Resumo: " + ", ".join(partes) + "."
    if e:
        cabeca += "  Resolva os [x] de cima pra baixo."
    else:
        cabeca += "  Nada impede de trabalhar."
    return cabeca


def formatar(itens, raiz):
    linhas = ["", "  DECUPA.VIDEO - conferência da instalação",
              "  pasta conferida: %s" % raiz, ""]
    for i in itens:
        linhas.append("  %s %s - %s" % (MARCA[i["estado"]], i["nome"], i["achado"]))
        if i["saida"]:
            linhas.append("       o que fazer: %s" % i["saida"])
    linhas.append("")
    linhas.append("  " + resumo(itens))
    linhas.append("")
    return "\n".join(linhas)


# ===================================================================
#  COLETA — toca o sistema. Tudo aqui pode falhar; nada aqui derruba.
# ===================================================================

def ler_env(caminho):
    """Lê o .env e devolve SÓ presença/tamanho/formato das chaves conhecidas.

    O valor da chave não sai desta função — nem no retorno, nem em log."""
    fatos = {"existe": os.path.isfile(caminho), "caminho": caminho, "chaves": {}}
    brutos = {}
    if fatos["existe"]:
        with open(caminho, encoding="utf-8-sig", errors="replace") as f:
            for linha in f:
                linha = linha.strip()
                if not linha or linha.startswith("#") or "=" not in linha:
                    continue
                nome, _, valor = linha.partition("=")
                brutos[nome.strip()] = valor.strip().strip('"').strip("'")
    for c in CHAVES:
        valor = brutos.get(c["env"], "")
        prefixo = c["prefixo"]
        fatos["chaves"][c["env"]] = {
            "presente": bool(valor),
            "tamanho": len(valor),
            "prefixo_ok": (None if (not prefixo or not valor)
                           else valor.startswith(prefixo)),
        }
    brutos.clear()          # o valor morre aqui
    return fatos


def _mesma_pasta(a, b):
    try:
        return os.path.normcase(os.path.realpath(a)) == \
               os.path.normcase(os.path.realpath(b))
    except Exception:
        return os.path.normcase((a or "").replace("\\", "/").rstrip("/")) == \
               os.path.normcase((b or "").replace("\\", "/").rstrip("/"))


def _versao_programa(nome):
    """Roda `<nome> -version` e devolve a 1a linha resumida. Nunca levanta."""
    caminho = None
    if nome in ("ffmpeg", "ffprobe"):
        # mesma régua do brain (PATH -> $DECUPA_* -> runtime privado -> SO);
        # o doctor reporta o CAMINHO realmente usado — no Mac o PATH de app
        # de GUI não tem ffmpeg e o which sozinho dizia "não achado"
        try:
            caminho = resolver_ffmpeg() if nome == "ffmpeg" else resolver_ffprobe()
        except Exception:
            caminho = None
        if caminho == nome:              # voltou o nome puro = não achou
            caminho = None
    if not caminho:
        try:
            import shutil
            caminho = shutil.which(nome)
        except Exception:
            caminho = None
    if not caminho:
        return {"achado": False}
    try:
        p = subprocess.run([caminho, "-version"], capture_output=True, text=True,
                           timeout=20)
        primeira = (p.stdout or p.stderr or "").splitlines()
        versao = "?"
        if primeira:
            pedacos = primeira[0].split()
            if len(pedacos) >= 3:
                versao = pedacos[2]
        return {"achado": True, "versao": versao, "caminho": caminho}
    except Exception as e:
        return {"achado": True, "versao": "? (%s)" % e.__class__.__name__,
                "caminho": caminho}


def _pasta_extensoes():
    if os.name == "nt":
        base = os.environ.get("APPDATA") or os.path.join(
            os.path.expanduser("~"), "AppData", "Roaming")
        return os.path.join(base, "Adobe", "CEP", "extensions")
    return os.path.join(os.path.expanduser("~"), "Library", "Application Support",
                        "Adobe", "CEP", "extensions")


def _pasta_painel():
    return os.path.join(_pasta_extensoes(), EXT_ID)


def _checar_python(_raiz):
    v = sys.version_info
    return [julgar_python({"versao": "%d.%d.%d" % (v.major, v.minor, v.micro),
                           "executavel": sys.executable})]


def _checar_pacotes(_raiz):
    import importlib
    fatos = {}
    for modulo, _pacote in PACOTES:
        try:
            m = importlib.import_module(modulo)
            fatos[modulo] = {"ok": True,
                             "versao": getattr(m, "__version__", "?")}
        except Exception as e:
            fatos[modulo] = {"ok": False, "erro": str(e)}
    return [julgar_pacotes(fatos)]


def _checar_ffmpeg(_raiz):
    return [julgar_programa("ffmpeg", _versao_programa("ffmpeg")),
            julgar_programa("ffprobe", _versao_programa("ffprobe"))]


def _checar_chaves(raiz):
    return julgar_chaves(ler_env(os.path.join(raiz, ".env")))


def _checar_painel(raiz):
    import json
    pasta = _pasta_painel()
    fatos = {"pasta": pasta, "existe": os.path.isdir(pasta), "raiz_atual": raiz,
             "project_root": None, "project_root_existe": False,
             "erro_config": None}
    if fatos["existe"]:
        cfg = os.path.join(pasta, "config.json")
        if not os.path.isfile(cfg):
            fatos["erro_config"] = "não existe config.json na pasta do painel"
        else:
            try:
                with open(cfg, encoding="utf-8-sig") as f:
                    dados = json.load(f)
                fatos["project_root"] = dados.get("projectRoot")
                fatos["project_root_existe"] = bool(
                    fatos["project_root"] and os.path.isdir(fatos["project_root"]))
            except Exception as e:
                fatos["erro_config"] = "%s: %s" % (e.__class__.__name__, e)
    return julgar_painel(fatos)


def _ler_portas_debug(caminho):
    import re
    with open(caminho, encoding="utf-8", errors="replace") as f:
        return re.findall(r'Port="(\d+)"', f.read())


def _checar_cep(raiz):
    pasta = _pasta_painel()
    dbg = os.path.join(pasta, ".debug")
    if not os.path.isfile(dbg):
        dbg = os.path.join(raiz, "extension-vibe", ".debug")
    fatos_dbg = {"existe": os.path.isfile(dbg), "portas": []}
    if fatos_dbg["existe"]:
        try:
            fatos_dbg["portas"] = _ler_portas_debug(dbg)
        except Exception:
            fatos_dbg["portas"] = []

    fatos_modo = {"suportado": os.name == "nt", "ligadas": [], "vistas": []}
    if fatos_modo["suportado"]:
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                                r"Software\Adobe") as adobe:
                i = 0
                while True:
                    try:
                        sub = winreg.EnumKey(adobe, i)
                    except OSError:
                        break
                    i += 1
                    if not sub.startswith("CSXS."):
                        continue
                    fatos_modo["vistas"].append(sub)
                    try:
                        with winreg.OpenKey(adobe, sub) as k:
                            valor, _t = winreg.QueryValueEx(k, "PlayerDebugMode")
                            if str(valor).strip() == "1":
                                fatos_modo["ligadas"].append(sub)
                    except OSError:
                        pass
        except Exception as e:
            fatos_modo["erro"] = "%s: %s" % (e.__class__.__name__, e)
    return [julgar_debug_mode(fatos_modo), julgar_debug(fatos_dbg)]


SEGUNDOS_DIAGNOSTICO_NARRATIVA = 20


def _diagnostico_do_motor(raiz, python_narrativa,
                          limite=SEGUNDOS_DIAGNOSTICO_NARRATIVA):
    """Roda brain/narrativa/diagnostico.py DENTRO da venv da Narrativa.

    O doctor roda no Python do cérebro, que não tem torch/whisperx — só o
    interpretador da venv sabe responder. Uma linha de JSON em stdout, saída
    0 sempre. Se demorar mais que `limite` ou responder qualquer outra coisa,
    devolve None e o item volta ao texto de antes: um diagnóstico não pode
    travar por causa de um import pesado.
    """
    script = os.path.join(raiz, "brain", "narrativa", "diagnostico.py")
    if not (python_narrativa and os.path.isfile(script)):
        return None
    try:
        saida = subprocess.run([python_narrativa, script],
                               capture_output=True, text=True, timeout=limite)
    except Exception:
        return None
    linhas = [l.strip() for l in (saida.stdout or "").splitlines() if l.strip()]
    if not linhas:
        return None
    try:
        dados = json.loads(linhas[-1])
    except Exception:
        return None
    return dados if isinstance(dados, dict) else None


def _checar_narrativa(raiz):
    # Mesmo contrato do motor e do painel (brain/narrativa/runtime.py): enxerga
    # a Narrativa instalada em %LOCALAPPDATA%/DECUPA.VIDEO mesmo quando o
    # painel roda de um checkout de desenvolvimento.
    try:
        from brain.narrativa.runtime import resolver_python_narrativa
        caminho = resolver_python_narrativa(raiz)
    except Exception:
        caminho = os.path.join(raiz, ".venv-narrativa")
    existe = bool(caminho) and os.path.exists(caminho)
    fatos = {"existe": existe, "caminho": caminho}
    if existe:
        motor = _diagnostico_do_motor(raiz, caminho)
        if motor:
            fatos["motor"] = motor
    return [julgar_narrativa(fatos)]


CHECAGENS = [
    ("Python", _checar_python),
    ("Bibliotecas de vídeo do cérebro", _checar_pacotes),
    ("ffmpeg / ffprobe", _checar_ffmpeg),
    ("Chaves de IA", _checar_chaves),
    ("Painel no Premiere", _checar_painel),
    ("Depurador do painel", _checar_cep),
    ("Fala por IA", _checar_narrativa),
]


def _seguro(nome, fn, *args):
    """Roda uma checagem. Se ela estourar, vira um item honesto em vez de
    derrubar o diagnóstico inteiro."""
    try:
        saida = fn(*args)
    except Exception as e:
        return [item(nome, INCERTO, "não consegui conferir isto (%s: %s)"
                     % (e.__class__.__name__, e))]
    if isinstance(saida, dict):
        return [saida]
    return list(saida or [])


def coletar(raiz=None, checagens=None):
    """Roda todas as checagens e devolve a lista de itens. NUNCA levanta."""
    raiz = raiz or RAIZ
    itens = []
    for nome, fn in (checagens if checagens is not None else CHECAGENS):
        itens.extend(_seguro(nome, fn, raiz))
    return itens


def sem_acento(texto):
    """Mesma mensagem, sem acento — pra terminal antigo que não aguenta acento."""
    import unicodedata
    t = (texto.replace("—", "-").replace("·", "-").replace("…", "...")
             .replace("“", '"').replace("”", '"'))
    t = unicodedata.normalize("NFKD", t)
    return "".join(c for c in t if not unicodedata.combining(c))


def imprimir(texto):
    """Mostra o diagnóstico. Se o terminal não aguentar acento, mostra sem acento
    — perder o acento é chato, perder o diagnóstico é inaceitável."""
    try:
        print(texto)
        return
    except UnicodeEncodeError:
        pass
    try:
        print(sem_acento(texto))
    except UnicodeEncodeError:
        print(sem_acento(texto).encode("ascii", "replace").decode("ascii"))


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    raiz = RAIZ
    if "--raiz" in argv:
        i = argv.index("--raiz")
        if i + 1 < len(argv):
            raiz = argv[i + 1]
    if "--ajuda" in argv or "-h" in argv or "--help" in argv:
        print("uso: py -3.12 -m brain.doctor [--raiz <pasta do projeto>]")
        print("confere a instalação e diz o que fazer em cada falha.")
        print("sai com 0 se nada trava o trabalho, 1 se tem bloqueador.")
        return 0
    itens = coletar(raiz)
    imprimir(formatar(itens, raiz))
    return codigo_saida(itens)


if __name__ == "__main__":
    sys.exit(main())
