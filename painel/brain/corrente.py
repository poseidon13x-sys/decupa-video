# -*- coding: utf-8 -*-
"""Corrente da Preparação automática (spec 2026-07-26 §3, §5) — o maestro.

Executa um plano gravado em disco (corrente.json), etapa por etapa, SERIALIZADO
(uma coisa pesada por vez — regra do editor): COPIAR+VERIFICAR → MANIFESTO →
PROXIES → MOVIMENTO → FALA → RESUMO → IDEIA. Os dois elos finais são da FILA
AUTOMATIZADA da aba Produzir (F5b) e só rodam quando o plano os arma. A
ATERRISSAGEM (importar/anexar no Premiere) fica "pendente" no plano e é
executada pelo painel quando o host está disponível.

Roda como processo destacado: sobrevive ao fechamento do painel e do Premiere.
Identidade própria (PID + heartbeat dentro do plano); NÃO usa o registro
vibe_processo_<pid>.json (que é lista de abate na abertura do painel).

CLI:
  corrente.py --plano <corrente.json>            executa/retoma o plano
  corrente.py --plano <corrente.json> --status   imprime o plano (JSON)
  corrente.py --listar <pasta>                   lista vídeos da origem (JSON)
  corrente.py --reconferir <pasta_trabalho>      reconfere o backup pelo
                                                 manifesto gravado (JSON)
  corrente.py --proxies-camera <pasta>           cobertura de proxies da pasta
                 [--proxies-em <pasta>]          (câmera + os já gerados; JSON)
"""
from __future__ import annotations

import argparse
import json
import math
import os
import queue
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO not in sys.path:
    sys.path.insert(0, REPO)

from brain import acervos as _acervos                # noqa: E402
from brain.editar import fala_auto_cli as _fala_auto  # noqa: E402
from brain.ingest import conferir_backup as _conferir_backup   # noqa: E402
from brain.ingest import copiar as _copiar          # noqa: E402
from brain.ingest import listar as _listar          # noqa: E402
from brain.ingest import manifesto as _manifesto    # noqa: E402
from brain.ingest import proxies_camera as _proxies_camera   # noqa: E402
# Onde mora o Python da Narrativa: contrato compartilhado com o painel
# (config.js). Re-exportado aqui porque o maestro e os testes sempre chamaram
# corrente.resolver_python_narrativa / caminhos_python_narrativa.
from brain.narrativa.runtime import (  # noqa: E402,F401
    caminhos_python_narrativa, resolver_python_narrativa)
from brain.proxies import gerar as _gerar           # noqa: E402
from brain.proxies import ready_consumer as _ready_consumer   # noqa: E402
from brain.proxies import ready_sidecar as _ready_sidecar   # noqa: E402
from brain.proxies import receita as _receita       # noqa: E402
from brain.util import processos as _processos      # noqa: E402

HEARTBEAT_S = 20
_VIGIA_CANCEL_S = 0.5       # o «pare» do editor não espera a etapa acabar
STALL_S = 10 * 60           # subprocesso mudo por 10 min = travado (spec §3)
_TRAVA_VIVA_S = 90          # heartbeat mais novo que isso = corrente viva
_PROGRESSO_DISCO_INTERVALO_S = 0.25
# «Quanto falta» só depois de amostra que se sustenta: um número chutado no
# primeiro segundo vira mentira no rodapé (a gravação de 25/08 mostrou «ETA 6h»
# num backup de 20 min). Bytes: 5 s de relógio E 256 MB andados; arquivos: 2
# arquivos medidos de verdade.
_ETA_MIN_SEGUNDOS = 5
_ETA_MIN_BYTES = 256 * 1048576
_ETA_MIN_ARQUIVOS = 2

_ESTADOS_ITEM = {"aguardando", "movimento_ok", "ritmo_ok", "cache", "erro"}
# FONTE da fala (pipeline_narrativa/asr.py, `elo: "fala"`) → porArquivo[nome].fala
_ESTADOS_FALA = {"transcrito", "cache", "erro"}
# Diário de texto do que os pipelines imprimiram (stdout+stderr), ao lado do
# corrente.json — diagnóstico à mão de um cartão parado, sem depender do painel.
ARQUIVO_LOG = "corrente.log"
LOG_MAX_BYTES = 5 * 1048576      # passou disso: vira corrente.log.1 e recomeça


def _agora_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class ReguaDoLote:
    """Quanto já andou do LOTE inteiro numa passagem de bytes.

    O progresso por arquivo («300 MB de 1 GB») não responde a pergunta do
    editor, que é «quanto falta pro backup acabar». Esta régua soma os
    arquivos já fechados com o que está em voo e, quando já mediu o
    suficiente, diz quantos segundos faltam. Bytes que não custaram tempo
    (arquivo que já estava lá) contam no andamento, mas NÃO entram na conta
    da velocidade — senão a estimativa fica otimista na retomada.

    A régua conta só bytes COPIADOS: a releitura da verificação é trabalho do
    mesmo arquivo, não andamento novo. Sem isso o lote voltava atrás no meio
    do backup («1,2 GB de 5 GB» virava «134 MB») e o «falta» pulava de 3 min
    pra 6 min a cada arquivo — gravação do aceite vivo do wp7b."""

    def __init__(self, bytes_total, passo=0, passos=0):
        self.bytes_total = max(0, int(bytes_total or 0))
        self.passo = int(passo or 0)
        self.passos = int(passos or 0)
        self.inicio = time.monotonic()
        self.fechados = 0        # bytes de arquivos já concluídos
        self.medidos = 0         # bytes que ESTA rodada moveu de fato
        self.voo = 0             # bytes do arquivo em curso
        self.estimou = False     # já publicou um «falta»? então não some mais

    def em_voo(self, bytes_feitos):
        """Andamento do arquivo em curso — nunca volta atrás dentro dele."""
        self.voo = max(self.voo, max(0, int(bytes_feitos or 0)))

    def concluir_arquivo(self, bytes_do_arquivo):
        """A cópia deste arquivo acabou (falta só reler pra conferir): a régua
        do lote já pode mostrar o arquivo inteiro e ficar parada aí."""
        self.voo = max(self.voo, max(0, int(bytes_do_arquivo or 0)))

    def fechar(self, bytes_do_arquivo, medido=True):
        n = max(0, int(bytes_do_arquivo or 0))
        self.fechados += n
        if medido:
            self.medidos += n
        self.voo = 0

    def feitos(self):
        return self.fechados + self.voo

    def eta(self):
        """Segundos que faltam — ou None enquanto a amostra for curta.

        Depois do primeiro «falta» publicado o número não desaparece mais
        neste passe: sumir e voltar é pior do que estar aproximado."""
        feitos = self.feitos()
        medidos = self.medidos + self.voo
        decorrido = time.monotonic() - self.inicio
        if medidos <= 0 or self.bytes_total <= 0 or decorrido <= 0:
            return None
        if not self.estimou and (decorrido < _ETA_MIN_SEGUNDOS
                                 or feitos < _ETA_MIN_BYTES):
            return None
        taxa = medidos / decorrido
        if taxa <= 0:
            return None
        self.estimou = True
        return int(round(max(0, self.bytes_total - feitos) / taxa))

    def foto(self):
        feitos = self.feitos()
        extras = {"bytesFeitosLote": int(feitos),
                  "bytesTotalLote": int(self.bytes_total)}
        if self.passos:
            extras["passo"] = self.passo
            extras["passos"] = self.passos
        eta = self.eta()
        if eta is not None:
            extras["etaSeg"] = eta
        return extras


# ------------------------------------------------------------------ plano I/O
def carregar_plano(caminho: str) -> dict:
    # utf-8-sig: aceita o plano com ou sem BOM (editores do Windows e o
    # PowerShell gravam com ele, e json.load recusaria).
    with open(caminho, "r", encoding="utf-8-sig") as f:
        return json.load(f)


def salvar_plano(caminho: str, plano: dict) -> None:
    """Escrita atômica (.tmp → replace, com .bak) — padrão da casa."""
    tmp, bak = caminho + ".tmp", caminho + ".bak"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(plano, f, ensure_ascii=False, indent=1)
    try:
        if os.path.exists(caminho):
            try:
                os.replace(caminho, bak)
            except OSError:
                pass
        os.replace(tmp, caminho)
    except OSError:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def heartbeat_fresco(plano: dict, agora: float | None = None) -> bool:
    """A corrente deste plano está viva? (mesma régua no painel)"""
    hb = str(plano.get("heartbeat") or "")
    if not hb:
        return False
    try:
        t = datetime.fromisoformat(hb).timestamp()
    except ValueError:
        return False
    return ((agora if agora is not None else time.time()) - t) < _TRAVA_VIVA_S


def processo_vivo(pid: int) -> bool:
    """Confere um PID sem enviar sinal nem encerrar processo no Windows."""
    try:
        numero = int(pid or 0)
    except (TypeError, ValueError):
        return False
    if numero <= 0:
        return False
    if os.name == "nt":
        import ctypes

        acesso_consulta = 0x1000  # PROCESS_QUERY_LIMITED_INFORMATION
        ainda_ativo = 259         # STILL_ACTIVE
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.OpenProcess(acesso_consulta, False, numero)
        if not handle:
            # Sem permissao ainda prova que o PID existe. PID ausente devolve
            # ERROR_INVALID_PARAMETER (87).
            return int(kernel32.GetLastError()) == 5
        try:
            codigo = ctypes.c_ulong()
            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(codigo)):
                return False
            return codigo.value == ainda_ativo
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(numero, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def corrente_viva(plano: dict, agora: float | None = None) -> bool:
    """Mesma regua do painel: terminal ou PID morto nunca esta rodando."""
    fase = str(((plano.get("estado") or {}).get("fase")
                or plano.get("fase") or "")).lower()
    if fase in {"concluida", "erro", "cancelada"}:
        return False
    return heartbeat_fresco(plano, agora=agora) and processo_vivo(plano.get("pid"))


# ------------------------------------------------------------------ runner
def _norm_midia(caminho):
    r"""Identidade de mídia no Windows, inclusive namespace ``\\?\``."""
    valor = str(caminho or "").replace("/", "\\")
    baixo = valor.lower()
    if baixo.startswith("\\\\?\\unc\\"):
        valor = "\\\\" + valor[8:]
    elif baixo.startswith("\\\\?\\"):
        valor = valor[4:]
    return os.path.normcase(os.path.normpath(valor))


def _fonte_selecao_timeline(plano):
    """Devolve a foto editorial da seleção, inclusive em planos D27 antigos."""
    fonte = plano.get("fonte")
    if not isinstance(fonte, dict):
        fonte = (plano.get("ideia") or {}).get("fonte")
    if not isinstance(fonte, dict) or fonte.get("tipo") != "selecao_timeline":
        return None
    caminho = str(fonte.get("timelinePath") or plano.get("timelinePath") or "").strip()
    if not caminho:
        return None
    return dict(fonte, timelinePath=caminho)


def _clipes_da_selecao_timeline(plano):
    fonte = _fonte_selecao_timeline(plano)
    if fonte is None:
        return None
    try:
        with open(fonte["timelinePath"], encoding="utf-8") as arquivo:
            foto = json.load(arquivo)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        raise ValueError("não consegui ler os trechos selecionados da timeline") from exc
    clipes = foto.get("clipes") if isinstance(foto, dict) else None
    if not isinstance(clipes, list) or not clipes:
        raise ValueError("a foto da timeline não trouxe os trechos selecionados")
    return clipes


def _aplicar_janelas_da_selecao(manifesto, plano):
    """Acrescenta somente as janelas da foto; outras origens ficam byte a byte."""
    fontes = _clipes_da_selecao_timeline(plano)
    if fontes is None:
        return False
    por_original = {}
    for fonte in fontes:
        if not isinstance(fonte, dict):
            continue
        original = str(fonte.get("original") or fonte.get("orig") or "")
        if not original:
            continue
        janelas = []
        for janela in fonte.get("janelas") or []:
            try:
                inicio, fim = float(janela["in"]), float(janela["out"])
            except (KeyError, TypeError, ValueError):
                continue
            if fim > inicio:
                janelas.append({"in": inicio, "out": fim})
        if janelas:
            por_original[_norm_midia(original)] = {
                "janelas": janelas,
                "fonteId": str(fonte.get("fonteId") or ""),
            }
    if not por_original:
        raise ValueError("a foto da timeline não trouxe janelas válidas")
    encontrados = 0
    for clipe in manifesto.get("clipes") or []:
        fonte = por_original.get(_norm_midia(clipe.get("original")))
        if fonte is None:
            continue
        clipe["janelas"] = fonte["janelas"]
        if fonte["fonteId"]:
            clipe["fonteId"] = fonte["fonteId"]
        encontrados += 1
    if encontrados != len(manifesto.get("clipes") or []):
        raise ValueError("a foto da timeline não corresponde aos arquivos selecionados")
    return True


def _itens_fala(plano, itens):
    """Seleciona fala por caminho completo; basename só para planos legados."""
    fala = plano.get("fala") or {}
    if fala.get("modo") != "selecao":
        return list(itens)
    pedidos = fala.get("arquivos") or []
    mapa = plano.get("mapa") or {}
    identidades, legados = set(), set()
    for pedido in pedidos:
        texto = str(pedido or "")
        if "/" not in texto and "\\" not in texto:
            legados.add(texto.lower())
            continue
        identidades.add(_norm_midia(texto))
        for origem, destino in mapa.items():
            if _norm_midia(origem) == _norm_midia(texto):
                identidades.add(_norm_midia(destino))
    return [
        item for item in itens
        if _norm_midia(item.get("caminho")) in identidades
        or os.path.basename(str(item.get("caminho") or "")).lower() in legados
    ]


def _itens_marcados_fala(plano, itens):
    """Arquivos que o editor classificou como Fala neste plano.

    ``modo=todos`` só significa Fala quando a etapa foi escolhida. Já uma lista
    explícita continua sendo uma marca válida mesmo se a transcrição foi
    desmarcada depois.
    """
    fala = plano.get("fala") or {}
    if fala.get("modo") == "selecao" and fala.get("arquivos"):
        return _itens_fala(plano, itens)
    if fala.get("modo") != "selecao" and (plano.get("etapas") or {}).get("fala"):
        return list(itens)
    return []


def _motivo_fala_pulada(quantidade):
    termo = "arquivo pulado" if quantidade == 1 else "arquivos pulados"
    verbo = "é fala" if quantidade == 1 else "são fala"
    pronome = "Analisá-lo" if quantidade == 1 else "Analisá-los"
    return ("{} {} — {}. {} encheria o acervo de takes de gente falando."
            .format(quantidade, termo, verbo, pronome))


def itens_progresso_movimento(manifest):
    """O mesmo contrato de ``largada.itensProgresso`` do painel.

    A corrente só produz estado; ``fila-ui.js`` continua sendo o único
    desenhista. IDs seguem o evento FONTE emitido pelo pipeline.
    """
    vistos = set()
    itens = []
    for clipe in (manifest or {}).get("clipes") or []:
        nome = os.path.basename(str(clipe.get("nome") or clipe.get("original") or "")
                                .replace("\\", "/"))
        ident = os.path.splitext(nome)[0]
        if not ident or ident in vistos:
            continue
        vistos.add(ident)
        itens.append({"id": ident, "nome": nome or ident, "estado": "aguardando"})
    return itens


def aplicar_evento_progresso(itens, evento):
    """Aplica FONTE a uma lista do contrato; evento desconhecido é ignorado."""
    evento = evento or {}
    ident = str(evento.get("id") or "")
    estado = str(evento.get("estado") or "")
    if not ident or estado not in _ESTADOS_ITEM:
        return False
    for item in itens or []:
        if str(item.get("id") or "") == ident:
            item["estado"] = estado
            return True
    return False


# «Refazer etapa» só alcança os elos do fim da corrente: eles trabalham em
# cima do que já está gravado no plano e não dependem do manifesto que o
# processo monta na memória (por isso copiar/manifesto/proxies/movimento/fala
# ficam de fora — refazer um deles é retomar a fila inteira).
ELOS_REFAZIVEIS = ("resumo", "ideia")


class Corrente:
    def __init__(self, caminho_plano: str):
        self.caminho = caminho_plano
        self.plano = carregar_plano(caminho_plano)
        self._trava = threading.Lock()
        self._parar_hb = threading.Event()
        # memória do «pare»: o flag some no primeiro aborto, o evento fica
        self._cancel_event = threading.Event()
        self._proc = None
        self._elo_atual = ""
        self._elo_inicio = None      # relógio do elo corrente (wp7b)
        self._lote = None            # régua de bytes do backup (wp7b)
        self._amostras_proxy = []    # segundos por proxy GERADO nesta rodada
        self._retomada_elos = ()     # «refazer etapa»: filtro desta rodada
        self._itens = []
        self._probes = {}
        # Plano novo mora em .../_decupar/lotes/<id>/corrente.json e ganha
        # recuperação isolada na própria pasta. Plano legado (inclusive os
        # criados fora dali por integrações antigas) mantém <destino>/_decupar.
        plano_abs = os.path.abspath(caminho_plano)
        marcador_lote = os.sep + "_decupar" + os.sep + "lotes" + os.sep
        if marcador_lote.casefold() in plano_abs.casefold():
            self._workdir = os.path.dirname(plano_abs)
        else:
            self._workdir = os.path.join(str(self.plano.get("destino") or ""), "_decupar")

    # ---------------- infra
    def _salvar(self):
        with self._trava:
            self.plano["heartbeat"] = _agora_iso()
            salvar_plano(self.caminho, self.plano)

    def _proxy_ready_dir(self):
        return os.path.join(self._workdir, "analise", "proxy_ready")

    def _proxy_ready_plan_id(self):
        return str(self.plano.get("idLote") or "")

    def _publicar_proxy_ready(self, item, resultado, codec):
        proxy = resultado.get("proxy") or _gerar.caminho_proxy(item["caminho"])
        return _ready_sidecar.publish(
            self._proxy_ready_dir(),
            original=item["caminho"],
            proxy=proxy,
            via=resultado.get("via") or "cpu",
            codec=codec,
            plan_id=self._proxy_ready_plan_id(),
        )

    def _hb_loop(self):
        while not self._parar_hb.wait(HEARTBEAT_S):
            self._salvar()

    def _cancelada(self) -> bool:
        return os.path.exists(self.caminho + ".cancelar")

    def _pediram_cancelar(self) -> bool:
        """O editor pediu pra parar? (o flag OU a memória dele)"""
        return self._cancel_event.is_set() or self._cancelada()

    def _matar_em_voo(self) -> None:
        """Mata o que está trabalhando AGORA: os ffmpegs deste processo e a
        árvore do subprocesso de decupagem (o pai e os netos do pool)."""
        try:
            _gerar.cancelar_ffmpegs_ativos()
        except Exception:
            pass
        proc = self._proc
        if proc is not None:
            try:
                _processos.terminate_tree(proc)
            except Exception:
                pass

    def _vigia_cancel(self) -> None:
        """Vigia do flag `.cancelar` em thread — nasce e morre com o heartbeat.

        Sem ele o «pare» só era lido na fronteira das etapas: um ffmpeg de 40
        min ou um pipeline mudo seguiam rodando depois do pedido. Aqui o
        pedido vira `_cancel_event` em até meio segundo e o que está em voo
        morre na hora. O flag NÃO é consumido aqui: quem consome (e carimba
        `fase = "cancelada"`) continua sendo o `_abortar_se_cancelada()`, na
        fronteira segura da etapa."""
        while not self._parar_hb.wait(_VIGIA_CANCEL_S):
            if not self._pediram_cancelar():
                continue
            self._cancel_event.set()
            self._matar_em_voo()

    def _foto_da_parada(self) -> dict:
        """Recibo «parou em X»: a última foto do progresso, com o elo em que a
        corrente estava. É o que o painel mostra no cartão da fila cancelada."""
        est = self.plano["estado"]
        prog = est.get("progresso") or {}

        def inteiro(valor):
            try:
                return int(valor)
            except (TypeError, ValueError):
                return 0

        return {
            "elo": str(self._elo_atual or est.get("fase") or ""),
            "atual": str(prog.get("atual") or ""),
            "feitos": inteiro(prog.get("feitos")),
            "total": inteiro(prog.get("total")),
            "detalhe": str(prog.get("detalhe") or ""),
            "em": _agora_iso(),
        }

    def _abortar_se_cancelada(self) -> bool:
        if not self._pediram_cancelar():
            return False
        self._cancel_event.set()
        est = self.plano["estado"]
        est["paradaEm"] = self._foto_da_parada()
        est["fase"] = "cancelada"
        est["erro"] = None
        self._salvar()
        try:
            os.remove(self.caminho + ".cancelar")
        except OSError:
            pass
        return True

    def _progresso(self, feitos, total, atual="", detalhe="", **metricas):
        progresso = {
            "feitos": int(feitos), "total": int(total),
            "atual": str(atual), "detalhe": str(detalhe)}
        progresso.update(metricas)
        progresso.update(self._reguas(feitos, total))
        self.plano["estado"]["progresso"] = progresso
        self._salvar()

    def _decorrido_do_elo(self) -> int:
        """Há quantos segundos este elo está rodando (wp7b).

        Vale em TODAS as fases: onde não há como estimar o que falta, o
        editor pelo menos vê o relógio andando. O relógio é o desta rodada —
        numa retomada o carimbo `tempos[elo].inicio` é o da rodada anterior e
        diria «4 h» pra um elo que começou agora."""
        if self._elo_inicio is not None:
            return max(0, int(time.monotonic() - self._elo_inicio))
        carimbo = (self.plano.get("tempos") or {}).get(self._elo_atual) or {}
        try:
            comeco = datetime.fromisoformat(str(carimbo.get("inicio") or ""))
        except (TypeError, ValueError):
            return 0
        if comeco.tzinfo is None:
            comeco = comeco.replace(tzinfo=timezone.utc)
        return max(0, int((datetime.now(timezone.utc) - comeco).total_seconds()))

    def _eta_dos_proxies(self, feitos, total) -> int | None:
        """Média medida por proxy GERADO nesta rodada × o que falta.

        Arquivo que já tinha proxy (ou que foi dispensado/cancelado) não custou
        tempo e não entra na média — senão a conta afunda e promete um fim que
        não vem."""
        if len(self._amostras_proxy) < _ETA_MIN_ARQUIVOS:
            return None
        media = sum(self._amostras_proxy) / float(len(self._amostras_proxy))
        return int(round(media * max(0, int(total) - int(feitos))))

    def _reguas(self, feitos, total) -> dict:
        """Campos que o painel lê por cima do progresso por arquivo (wp7b):
        o relógio do elo, o passe do backup, o andamento do lote e — só onde a
        corrente MEDE — quantos segundos faltam."""
        extras = {"decorridoSeg": self._decorrido_do_elo()}
        fase = str((self.plano.get("estado") or {}).get("fase") or "")
        if fase == "copiar" and self._lote is not None:
            extras.update(self._lote.foto())
        elif fase == "proxies":
            eta = self._eta_dos_proxies(feitos, total)
            if eta is not None:
                extras["etaSeg"] = eta
        return extras

    def _medidor_transferencia(self, feitos, total, atual):
        """Publica bytes e taxa sem transformar cada bloco em escrita de JSON."""
        def criar(subetapa, iniciar_agora=False, copiando=True):
            inicio = [time.monotonic() if iniciar_agora else None]
            ultima_foto = [None]

            def medir(bytes_feitos, bytes_total):
                agora = time.monotonic()
                if inicio[0] is None:
                    inicio[0] = agora
                n = max(0, int(bytes_feitos or 0))
                teto = max(0, int(bytes_total or 0))
                terminou = teto > 0 and n >= teto
                if (ultima_foto[0] is not None and not terminou and
                        agora - ultima_foto[0] < _PROGRESSO_DISCO_INTERVALO_S):
                    return
                decorrido = max(agora - inicio[0], 0.001)
                if self._lote is not None:
                    if copiando:
                        self._lote.em_voo(n)
                    else:
                        # verificando: o arquivo JÁ foi gravado inteiro; a
                        # régua do lote não anda com os bytes relidos
                        self._lote.concluir_arquivo(max(teto, n))
                taxa = (n / 1048576.0) / decorrido if n else 0.0
                percentual = int(round(100.0 * n / teto)) if teto else 0
                self._progresso(
                    feitos, total, atual, subetapa,
                    bytesFeitos=n, bytesTotal=teto,
                    mbps=round(taxa, 1),
                    percentual=max(0, min(100, percentual)))
                ultima_foto[0] = agora

            return medir

        copia = criar("copiando", iniciar_agora=True)
        copia.verificacao = criar("verificando", copiando=False)
        return copia

    def _por_arquivo(self, nome):
        return self.plano["estado"]["porArquivo"].setdefault(nome, {})

    def _guardar_hash(self, fa, entregue, resultado, prefixo=""):
        """Guarda a identidade do que foi entregue no destino.

        Duas leituras do mesmo fato: `porArquivo[nome].hash/.bytes` (e
        `.proxy_hash/.proxy_bytes` pro proxy que veio do cartão) é o que o
        relatório e o painel mostram por arquivo; `plano["hashes"]` é o mapa
        destino→hash que a auditoria consome direto, sem ter que descobrir
        qual original é dono de qual proxy. Ele fica no plano de propósito:
        assim uma retomada em outro processo ainda dispensa reler o cartão."""
        assinatura = str(resultado.get("hash") or "")
        if not assinatura:
            return
        fa[prefixo + "hash"] = assinatura
        fa[prefixo + "bytes"] = int(resultado.get("bytes") or 0)
        self.plano.setdefault("hashes", {})[entregue] = assinatura

    def _evento_fonte_fala(self, evento):
        """FONTE do pipeline da fala (`elo: "fala"`): o estado vai para
        `porArquivo[nome]["fala"]` e NUNCA para a lista `itens` do movimento
        (o id sem extensão é o mesmo — um «erro» da fala pintaria o movimento).
        Só espelha arquivo que a etapa da fala já pôs na lista; «erro» de uma
        janela não é apagado por outra janela do mesmo arquivo que deu certo.
        Ao fim do pipeline, `_etapa_fala` grava o veredito ok/erro como sempre."""
        evento = evento or {}
        nome = str(evento.get("nome") or "")
        estado = str(evento.get("estado") or "")
        por = self.plano["estado"].setdefault("porArquivo", {})
        if not nome or estado not in _ESTADOS_FALA or nome not in por:
            return False
        atual = por[nome].get("fala")
        if atual == "erro" and estado != "erro":
            return False
        por[nome]["fala"] = estado
        if evento.get("fonte_asr"):
            por[nome]["fala_asr"] = str(evento["fonte_asr"])
        self._salvar()
        return True

    def _evento_fonte(self, evento):
        if str((evento or {}).get("elo") or "") == "fala":
            self._evento_fonte_fala(evento)
            return
        itens = self.plano["estado"].setdefault("itens", [])
        if aplicar_evento_progresso(itens, evento):
            # wp7e/E1: o mesmo fato, também por arquivo. `itens` é a lista do
            # contrato F6 (id sem extensão) e continua intacta; `porArquivo` é
            # onde a lista do cartão lê o que aconteceu com CADA arquivo, em
            # todos os elos. Só espelha quem já está na lista — evento de um
            # id desconhecido não inventa arquivo.
            ident = str((evento or {}).get("id") or "")
            for item in itens:
                if str(item.get("id") or "") == ident:
                    nome = str(item.get("nome") or "")
                    if nome:
                        self._por_arquivo(nome)["movimento"] = str(item["estado"])
                    break
            self._salvar()

    # ---------------- etapas
    def _etapa_copiar(self):
        p = self.plano
        etapas = p.get("etapas") or {}
        backup = etapas.get("backup", p.get("modo") == "cartao")
        if p.get("modo") == "cartao" and not backup:
            est = p["estado"]
            est["fase"] = "erro"
            est["erro"] = ("O backup do cartão não foi marcado. Nada foi processado; "
                           "marque Backup ou use Pasta já no computador.")
            self._salvar()
            return False
        if p.get("modo") != "cartao":
            # modo pasta: o material já mora no destino — o mapa é identidade
            p["mapa"] = {c: c for c in p.get("selecao", [])}
            return True
        est = p["estado"]
        est["fase"] = "copiar"
        selecao = p.get("selecao", [])
        mapa = p.setdefault("mapa", {})
        usados = {os.path.basename(v).lower() for v in mapa.values()}
        total = len(selecao)

        # Espaço ANTES de começar: material de evento não pode ficar pela metade
        # porque o disco encheu no arquivo 90 de 121.
        precisa = 0
        tamanhos = {}
        for origem in selecao:
            ja_esta = origem in mapa and os.path.exists(mapa[origem])
            try:
                tamanhos[origem] = os.path.getsize(mapa[origem] if ja_esta else origem)
            except OSError:
                tamanhos[origem] = 0
            if not ja_esta:
                precisa += tamanhos[origem]
        espaco = _conferir_backup.cabe(p["destino"], precisa)
        p["saidas"]["espaco"] = espaco
        if not espaco["cabe"]:
            est["fase"] = "erro"
            est["erro"] = ("Espaço insuficiente no destino: preciso de ~{:.1f} GB e há {:.1f} GB "
                           "livres. Nada foi copiado.").format(
                espaco["necessario"] / 1073741824.0, espaco["livre"] / 1073741824.0)
            self._salvar()
            return False
        # Passe 1 de 2 do backup (o 2 é a conferência): a régua do lote é o
        # que responde «quanto falta pro backup acabar».
        self._lote = ReguaDoLote(sum(tamanhos.values()), passo=1, passos=2)
        for i, origem in enumerate(selecao):
            if self._abortar_se_cancelada():
                return False
            nome = os.path.basename(origem)
            if origem in mapa and os.path.exists(mapa[origem]):
                # já estava lá: anda na régua, mas não conta na velocidade.
                # wp7e/E1: e CARIMBA — sem isso o arquivo ficava sem fato
                # nenhum e a lista da tela o mostrava «esperando» até o fim.
                self._por_arquivo(nome)["copia"] = "ja_existia"
                self._lote.fechar(tamanhos.get(origem, 0), medido=False)
                self._progresso(i + 1, total, nome, "já copiado")
                continue
            destino = os.path.join(p["destino"], nome)
            # colisão de nome vinda de subpastas diferentes do cartão →
            # prefixa com a pasta-mãe em vez de sobrescrever
            if origem not in mapa and nome.lower() in usados:
                pai = os.path.basename(os.path.dirname(origem)) or "b"
                destino = os.path.join(p["destino"], pai + "_" + nome)
            bytes_total = tamanhos.get(origem, 0)
            self._progresso(
                i, total, nome, "copiando", bytesFeitos=0,
                bytesTotal=bytes_total, mbps=0.0, percentual=0)
            r = _copiar.copiar_verificado(
                origem, destino, self._medidor_transferencia(i, total, nome))
            if r["status"] == "falha":                       # 1 retentativa
                r = _copiar.copiar_verificado(
                    origem, destino, self._medidor_transferencia(i, total, nome))
            fa = self._por_arquivo(nome)
            fa["copia"] = r["status"]
            if r.get("conflito"):
                fa["conflito"] = r["conflito"]
            if r["status"] in ("ok", "ja_existia", "conflito"):
                # o destino REAL pode ter mudado (nome livre em conflito)
                entregue = r.get("destino") or destino
                mapa[origem] = entregue
                usados.add(os.path.basename(entregue).lower())
                self._guardar_hash(fa, entregue, r)
            else:
                fa["motivo"] = r.get("motivo", "")
            self._lote.fechar(bytes_total, medido=r["status"] == "ok")
            self._progresso(i + 1, total, nome, "")

        if not self._copiar_proxies_do_cartao(selecao, mapa):
            return False          # cancelada no meio dos proxies do cartão
        return self._conferir_backup_do_lote()

    def _pares_explicitos(self):
        """proxyPares do plano (no modo cartão já remapeados pro destino), por
        identidade do original. Par ambíguo, ou proxy igual ao original, fica
        de fora — nunca se adota o bruto como proxy dele mesmo (gravação de
        25/08: «escolher…» aceitou P1053888.MOV ← P1053888.MOV)."""
        pares, donos, conflitos = {}, {}, set()
        for par in self.plano.get("proxyPares") or []:
            if not isinstance(par, dict):
                continue
            original = str(par.get("original") or "")
            proxy = str(par.get("proxy") or "")
            co, cp = _norm_midia(original), _norm_midia(proxy)
            if not co or not cp or co == cp:
                continue
            if co in pares and _norm_midia(pares[co]) != cp:
                conflitos.add(co)
            dono = donos.get(cp)
            if dono and dono != co:
                conflitos.add(dono)
                conflitos.add(co)
            pares[co] = proxy
            donos[cp] = co
        for chave in conflitos:
            pares.pop(chave, None)
        return pares

    def _copiar_proxies_do_cartao(self, selecao, mapa):
        r"""O backup leva os proxies junto e REMAPEIA os pares para o destino.

        Gravação de 25/08: o cartão tinha a pasta `Proxies` casada na tela (31/32), o
        backup copiou só os originais (listar.py poda a pasta), `proxyPares`
        ficou apontando pro cartão e a etapa de proxies regerou tudo no
        destino. Aqui cada original copiado leva o proxy que o painel casou —
        ou o que existe pela convenção `<dir>\Proxies\<base>_Proxy.mov` — para
        `<destino>\Proxies\<nome>`, com a mesma cópia verificada."""
        p = self.plano
        explicitos = self._pares_explicitos()
        pasta_proxies = os.path.join(p["destino"], "Proxies")
        mapa_proxies = p.setdefault("mapaProxies", {})
        novos_pares, pendentes = [], []
        for origem in selecao:
            destino_original = mapa.get(origem)
            if not destino_original:
                continue
            proxy = explicitos.get(_norm_midia(origem)) or ""
            if not proxy:
                candidatos = _gerar.candidatos_existentes(origem)
                proxy = candidatos[0] if candidatos else ""
            if not proxy or not os.path.isfile(proxy):
                continue
            if _norm_midia(proxy) == _norm_midia(origem):
                continue
            pendentes.append((origem, destino_original, proxy))
        total = len(pendentes)
        copiados = 0
        tamanhos = {}
        for _o, _d, proxy in pendentes:
            try:
                tamanhos[proxy] = os.path.getsize(proxy)
            except OSError:
                tamanhos[proxy] = 0
        # continua o passe 1 do backup: o proxy do cartão é material copiado
        self._lote = ReguaDoLote(sum(tamanhos.values()), passo=1, passos=2)
        for j, (origem, destino_original, proxy) in enumerate(pendentes):
            if self._abortar_se_cancelada():
                return False
            nome = os.path.basename(proxy)
            entregue = mapa_proxies.get(proxy)
            if entregue and os.path.exists(entregue):
                novos_pares.append({"original": destino_original, "proxy": entregue})
                self._lote.fechar(tamanhos.get(proxy, 0), medido=False)
                continue
            os.makedirs(pasta_proxies, exist_ok=True)
            alvo = os.path.join(pasta_proxies, nome)
            self._progresso(j, total, nome, "copiando proxy")
            r = _copiar.copiar_verificado(
                proxy, alvo, self._medidor_transferencia(j, total, nome))
            if r["status"] == "falha":                       # 1 retentativa
                r = _copiar.copiar_verificado(
                    proxy, alvo, self._medidor_transferencia(j, total, nome))
            fa = self._por_arquivo(os.path.basename(origem))
            if r["status"] in ("ok", "ja_existia", "conflito"):
                entregue = r.get("destino") or alvo
                mapa_proxies[proxy] = entregue
                novos_pares.append({"original": destino_original, "proxy": entregue})
                fa["proxy_copia"] = r["status"]
                self._guardar_hash(fa, entregue, r, prefixo="proxy_")
                copiados += 1
            else:
                fa["proxy_copia"] = "falha"
                fa["proxy_copia_motivo"] = r.get("motivo", "")
            self._lote.fechar(tamanhos.get(proxy, 0), medido=r["status"] == "ok")
            self._progresso(j + 1, total, nome, "")
        if novos_pares or p.get("proxyPares"):
            p["proxyPares"] = novos_pares
        p["saidas"]["proxies_copiados"] = copiados
        self._salvar()
        return True

    def _conferir_backup_do_lote(self):
        """Auditoria independente ao fim da cópia: relê origem e destino de
        cada par e diz se o lote está redondo. É o que autoriza esvaziar o
        cartão — e o manifesto permite reconferir depois, sem ele."""
        p = self.plano
        mapa = p.get("mapa", {})
        if p.get("modo") != "cartao" or not mapa:
            return True
        # os proxies copiados entram na mesma auditoria e no mesmo manifesto:
        # o backup só fecha inteiro (originais + proxies)
        mapa_proxies = p.get("mapaProxies") or {}
        mapa_total = dict(mapa)
        mapa_total.update(mapa_proxies)
        est = p["estado"]
        est["fase"] = "copiar"
        pares = list(mapa_total.items())          # a mesma ordem do conferir_lote
        nomes = [os.path.basename(o) for o, _ in pares]
        total = len(pares)
        bytes_total = 0
        for _origem, destino_ in pares:
            try:
                bytes_total += os.path.getsize(destino_)
            except OSError:
                pass
        # Bytes na conferência (mesma régua da cópia): sem isso a barra fica
        # parada por minutos no passe 2. Throttle igual ao do disco pra não
        # transformar cada bloco de 8 MB numa gravação do plano.
        andamento = {"i": 0, "base": 0, "ultima": None}
        # Passe 2 de 2: mesma régua de lote da cópia, para o rodapé não trocar
        # de idioma no meio do backup.
        self._lote = ReguaDoLote(bytes_total, passo=2, passos=2)

        def pintar(feitos, nome, bytes_feitos, forcar=False):
            agora = time.monotonic()
            if (not forcar and andamento["ultima"] is not None and
                    agora - andamento["ultima"] < _PROGRESSO_DISCO_INTERVALO_S):
                return
            andamento["ultima"] = agora
            pct = int(round(100.0 * bytes_feitos / bytes_total)) if bytes_total else 0
            self._progresso(
                feitos, total, nome, "conferindo o backup",
                bytesFeitos=int(bytes_feitos), bytesTotal=int(bytes_total),
                percentual=max(0, min(100, pct)))

        def por_bytes(lidos, _total_do_arquivo):
            i = andamento["i"]
            self._lote.em_voo(int(lidos or 0))
            pintar(i, nomes[i] if i < len(nomes) else "",
                   andamento["base"] + int(lidos or 0))

        def andar(feitos, tot, r):
            andamento["i"] = feitos
            andamento["base"] += int(r.get("bytes") or 0)
            self._lote.fechar(int(r.get("bytes") or 0))
            if self._pediram_cancelar():
                return
            pintar(feitos, r.get("nome", ""), andamento["base"], forcar=True)

        pintar(0, "", 0, forcar=True)
        resultado = _conferir_backup.conferir_lote(
            mapa_total, andar, cancelado=self._pediram_cancelar,
            hashes=p.get("hashes") or {}, progresso_bytes=por_bytes)
        if resultado["veredito"] == "cancelada":
            # auditoria pela metade não vira veredito do lote: nada é gravado
            # em saidas["backup"] nem no manifesto — só o recibo de parada.
            self._cancel_event.set()
            return not self._abortar_se_cancelada()
        conflitos = [{"nome": n, "motivo": v["conflito"]}
                     for n, v in est["porArquivo"].items() if v.get("conflito")]
        p["saidas"]["backup"] = {
            "veredito": resultado["veredito"],
            "conferidos": resultado["conferidos"],
            "total": resultado["total"],
            "bytes": resultado["bytes"],
            "divergentes": resultado["divergentes"],
            "faltando": resultado["faltando"],
            "conflitos": conflitos,
            "em": resultado["em"],
        }
        try:
            _conferir_backup.gravar_manifesto(
                self._workdir, resultado,
                {"origem": p.get("origem", ""), "destino": p.get("destino", ""),
                 "proxies": len(mapa_proxies)})
        except OSError as e:
            p["saidas"]["backup"]["manifesto_erro"] = str(e)
        self._salvar()

        # Backup com problema PARA a corrente: processar material incompleto e
        # depois dizer que está pronto seria pior do que não processar.
        if resultado["veredito"] == "problemas":
            est["fase"] = "erro"
            est["erro"] = ("O backup não fechou: {} de {} conferidos, {} divergente(s), "
                           "{} faltando. Nenhum arquivo foi apagado — confira o relatório "
                           "e mantenha o cartão até resolver."
                           ).format(resultado["conferidos"], resultado["total"],
                                    len(resultado["divergentes"]), len(resultado["faltando"]))
            self._salvar()
            return False
        return True

    def _arquivos_no_destino(self):
        return [v for v in self.plano.get("mapa", {}).values() if os.path.exists(v)]

    def _etapa_manifesto(self):
        p = self.plano
        est = p["estado"]
        est["fase"] = "manifesto"
        arquivos = self._arquivos_no_destino()
        itens, ilegiveis = [], []
        total = len(arquivos)
        bytes_material, duracao_material = 0, 0.0
        for i, caminho in enumerate(arquivos):
            if self._abortar_se_cancelada():
                return False
            nome = os.path.basename(caminho)
            self._progresso(i, total, nome, "lendo metadados")
            try:
                bytes_material += os.path.getsize(caminho)
            except OSError:
                pass
            situacao, probe = _manifesto.classificar(caminho)
            try:
                duracao_do_arquivo = float((probe or {}).get("duracao") or 0.0)
            except (TypeError, ValueError):
                duracao_do_arquivo = 0.0
            duracao_material += duracao_do_arquivo
            if duracao_do_arquivo > 0:
                # wp7e/E3: a duração POR ARQUIVO é o que deixa a comparação
                # honesta — «6 min de material analisados» tem de somar só os
                # arquivos que o elo realmente tocou, nunca o lote inteiro.
                self._por_arquivo(nome)["duracaoSeg"] = round(duracao_do_arquivo, 3)
            if situacao == "ilegivel":
                ilegiveis.append({"nome": nome, "motivo": "arquivo não pôde ser lido"})
                self._por_arquivo(nome)["leitura"] = "ilegivel"
                continue
            self._probes[caminho] = probe
            itens.append({"caminho": caminho, "probe": probe})
        p["saidas"]["ilegiveis"] = ilegiveis
        erro = _manifesto.checar_sanidade(total, len(ilegiveis))
        if erro:
            est["fase"] = "erro"
            est["erro"] = erro
            self._salvar()
            return False
        self._itens = itens
        if total:
            # O tamanho do material o editor já vê; o TEMPO dele só existia
            # dentro do probe e era jogado fora — e é ele que responde «8 min
            # de análise pra quanto material?». Arquivo ilegível conta como
            # arquivo e como bytes, mas não tem duração pra somar.
            p["saidas"]["material"] = {
                "arquivos": int(total),
                "bytes": int(bytes_material),
                "duracaoSeg": round(float(duracao_material), 3),
            }
        # A fila fotografa a timeline editorial no disparo. O formato dominante
        # do material continua registrado para diagnóstico, mas não pode fazer
        # uma entrega 4K virar 5888x3312 só porque esse é o tamanho do bruto.
        formato_material = self._formato_dominante(itens)
        p["saidas"]["formato_material"] = formato_material
        editorial = p.get("sequencia") or {}
        try:
            formato_editorial = {
                "w": int(editorial.get("w") or 0),
                "h": int(editorial.get("h") or 0),
                "fps": float(editorial.get("fps") or 0),
            }
        except (TypeError, ValueError, OverflowError, AttributeError):
            formato_editorial = {"w": 0, "h": 0, "fps": 0}
        if (formato_editorial["w"] > 0 and formato_editorial["h"] > 0
                and formato_editorial["fps"] > 0
                and math.isfinite(formato_editorial["fps"])):
            p["saidas"]["formato"] = formato_editorial
        else:
            p["saidas"]["formato"] = formato_material
        self._progresso(total, total, "", "")
        return True

    @staticmethod
    def _formato_dominante(itens):
        """Resolução/fps mais frequentes no lote — o material de um evento pode
        ter um clipe fora do padrão, e ele não pode definir a sequência."""
        contagem = {}
        for item in itens:
            pr = item.get("probe") or {}
            w = int(pr.get("largura") or 0)
            h = int(pr.get("altura") or 0)
            fps = float(pr.get("fps") or 0)
            if not (w and h and fps):
                continue
            chave = (w, h, round(fps, 3))
            contagem[chave] = contagem.get(chave, 0) + 1
        if not contagem:
            return {}
        (w, h, fps), n = max(contagem.items(), key=lambda kv: kv[1])
        return {"w": w, "h": h, "fps": fps, "arquivos": n, "variantes": len(contagem)}

    def _proxy_cancelado(self, caminho, nome, resultado) -> bool:
        """Proxy cortado no meio não é falha nem é pronto: é «cancelado».

        A transcodificação escreve num `<base>_Proxy.part.mov` e só promove
        depois de conferir — o corte deixa esse .part pra trás, e ele não pode
        sobrar no disco (a retomada acabaria adotando um proxy truncado como
        se estivesse pronto). A contingência é a exceção: o .part de lá pode
        ser do Media Encoder em voo, que não é nosso pra apagar."""
        if (resultado or {}).get("status") != "contingencia":
            try:
                _gerar.limpar_parciais(caminho)
            except OSError:
                pass
        fa = self._por_arquivo(nome)
        fa["proxy"] = "cancelado"
        fa.pop("proxy_via", None)
        return self._abortar_se_cancelada()

    def _etapa_proxies(self):
        p = self.plano
        if not p["etapas"].get("proxies"):
            return True
        est = p["estado"]
        est["fase"] = "proxies"
        self._amostras_proxy = []      # a média do «falta» é só desta rodada
        preset = p.get("preset") or {}
        escala = preset.get("escala", "metade")
        codec = "prores" if preset.get("codec") == "prores" else "h264"
        pedido = preset.get("encoder") or ""
        if codec == "prores" or not pedido or pedido == "auto":
            # Prova 0,4 s do maior arquivo do lote: a antiga amostra H.264
            # 8-bit 640x360 podia aprovar uma placa que recusaria o HEVC 10-bit
            # 5888x3312 real. É somente leitura; a saída continua em %TEMP%.
            amostra = max(
                self._itens,
                key=lambda item: (
                    int((item.get("probe") or {}).get("largura") or 0) *
                    int((item.get("probe") or {}).get("altura") or 0)),
                default=None,
            )
            kwargs_prova = {
                "origem": amostra.get("caminho") if amostra else None,
                "probe": amostra.get("probe") if amostra else None,
            }
            if codec == "prores":
                kwargs_prova["codec"] = "prores"
            via = _receita.detectar_via(**kwargs_prova)
        else:
            via = _receita.normalizar_via(pedido)
        p["saidas"]["aceleracao"] = via
        p["saidas"]["formato_proxy"] = codec
        self._salvar()
        contingencia = p["saidas"].setdefault("contingencia", [])
        total = len(self._itens)
        consumer = None
        if (
            os.environ.get("DECUPAR_PROXY_READY_WARM") == "1"
            and p["etapas"].get("movimento")
        ):
            consumer = _ready_consumer.ReadyConsumer(
                ready_dir=self._proxy_ready_dir(),
                plan_id=self._proxy_ready_plan_id(),
                workdir=self._workdir,
                destination=p["destino"],
                repo=REPO,
                cancel_path=self.caminho + ".cancelar",
            )
        consumer_summary = None
        # WP3: o par que o painel casou (ou que o backup copiou) vale ANTES de
        # gerar — inclusive fora da convenção <base>_Proxy.mov (Sony SUB, .mp4,
        # pasta apontada). Gravação de 25/08: a etapa re-varria só o destino e
        # regerava tudo.
        pares = self._pares_explicitos()
        # take só de fala não usa proxy (a fala transcreve o áudio; o movimento
        # já pula esses arquivos) — gerar aqui era trabalho e espera à toa
        # (gravação de 25/08: 3 takes de fala na conta de «4 sem proxy»)
        dispensados_fala = set()
        if not p.get("movimento_nas_falas"):
            for item_fala in _itens_marcados_fala(p, self._itens):
                dispensados_fala.add(_norm_midia(item_fala.get("caminho")))
        p["saidas"]["proxies_dispensados_fala"] = len(dispensados_fala)
        try:
            for i, item in enumerate(self._itens):
                if self._abortar_se_cancelada():
                    return False
                caminho, probe = item["caminho"], item.get("probe")
                nome = os.path.basename(caminho)
                if _norm_midia(caminho) in dispensados_fala:
                    self._por_arquivo(nome)["proxy"] = "dispensado_fala"
                    self._progresso(i + 1, total, nome, "")
                    continue
                self._progresso(i, total, nome, "gerando proxy")
                r = None
                proxy_explicito = pares.get(_norm_midia(caminho))
                if proxy_explicito:
                    r = _gerar.adotar_caminho(caminho, proxy_explicito, probe, "vinculo")
                if r is None:
                    marca = time.monotonic()
                    r = _gerar.gerar_um(caminho, probe, escala, via, codec=codec)
                    if self._cancel_event.is_set():
                        return not self._proxy_cancelado(caminho, nome, r)
                    if r["status"] in ("falha", "divergente"):    # 1 retentativa
                        r = _gerar.gerar_um(caminho, probe, escala, via, codec=codec)
                        if self._cancel_event.is_set():
                            return not self._proxy_cancelado(caminho, nome, r)
                    if r["status"] != "ja_existia":
                        # amostra do «quanto falta»: só arquivo transcodificado
                        self._amostras_proxy.append(
                            max(0.0, time.monotonic() - marca))
                fa = self._por_arquivo(nome)
                fa["proxy"] = r["status"]
                fa["proxy_via"] = r.get("via") or via
                if r["status"] in ("ok", "ja_existia"):
                    try:
                        self._publicar_proxy_ready(item, r, codec)
                        fa["proxy_ready"] = "ok"
                        if consumer is not None:
                            consumer.submit()
                    except _ready_sidecar.ReadySidecarError as exc:
                        # O sidecar acelera retomada/aquecimento, mas nunca invalida
                        # um proxy que ja passou pela verificacao e promocao atomica.
                        fa["proxy_ready"] = "falha"
                        fa["proxy_ready_motivo"] = str(exc)
                if r.get("caiu_para_cpu"):
                    fa["proxy_queda"] = r["caiu_para_cpu"]
                if r.get("avisos") and r["status"] in ("ok", "ja_existia"):
                    # cosmético relaxado (cor, proporção): o proxy serve, mas o
                    # relatório da manhã diz que o metadado ficou diferente
                    fa["proxy_avisos"] = "; ".join(r["avisos"])
                if r["status"] == "contingencia":
                    if nome not in contingencia:
                        contingencia.append(nome)
                elif r["status"] in ("falha", "divergente"):
                    fa["motivo"] = "; ".join(r.get("motivos") or [])
                    if nome not in contingencia:
                        contingencia.append(nome)
                self._progresso(i + 1, total, nome, "")
        finally:
            if consumer is not None:
                consumer_summary = consumer.close(
                    cancel=est.get("fase") == "cancelada" or self._pediram_cancelar(),
                    timeout_s=_ready_consumer.configured_join_timeout(
                        os.environ.get("DECUPAR_PROXY_READY_JOIN_TIMEOUT_S")),
                    cancel_grace_s=5.0,
                )
                p["saidas"]["proxy_ready_warm"] = consumer_summary
        if consumer_summary is not None and (
            consumer_summary.get("timed_out", False)
            or not consumer_summary.get("joined", True)
        ):
            est["fase"] = "erro"
            est["erro"] = (
                "O aquecimento de analise nao encerrou no teto seguro; "
                "a etapa de movimento nao foi iniciada para evitar dois escritores.")
            self._salvar()
            return False
        p["saidas"]["proxy_ready"] = len(
            _ready_sidecar.load_valid(
                self._proxy_ready_dir(), plan_id=self._proxy_ready_plan_id()))
        if self._abortar_se_cancelada():
            return False
        return True

    # ---------------- subprocessos de decupagem
    def _caminho_diario(self):
        return os.path.join(os.path.dirname(os.path.abspath(self.caminho)), ARQUIVO_LOG)

    def _diario(self, texto):
        """Uma linha em `corrente.log` (ao lado do corrente.json). Nunca
        derruba a fila: disco cheio/sem permissão só desliga o diário."""
        if getattr(self, "_diario_off", False):
            return
        caminho = self._caminho_diario()
        try:
            if (os.path.exists(caminho)
                    and os.path.getsize(caminho) > LOG_MAX_BYTES):
                os.replace(caminho, caminho + ".1")
            with open(caminho, "a", encoding="utf-8", errors="replace") as fh:
                fh.write(time.strftime("%H:%M:%S ") + str(texto) + "\n")
        except OSError:
            self._diario_off = True

    def _rodar_pipeline(self, rotulo, cmd, cwd):
        """Roda um pipeline com watchdog de silêncio (STALL_S). 1 retentativa.
        Devolve {"ok": bool, "xmls": [...], "resumo": dict|None, "motivo": str,
        "erro": str} — "erro" é a última linha `ERRO <frase leiga>` que o
        pipeline imprimiu (o diretor recusa assim), pro relatório falar a
        língua do editor em vez de "terminou com código 1"."""
        env = dict(os.environ)
        env["PYTHONPATH"] = REPO
        env["PYTHONUNBUFFERED"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        saida = {"ok": False, "xmls": [], "resumo": None, "motivo": "", "erro": "",
                 "vaos": None}
        for tentativa in (1, 2):
            saida = {"ok": False, "xmls": [], "resumo": None, "motivo": "", "erro": "",
                 "vaos": None}
            self._diario("== %s · %s · tentativa %d · %s" % (
                _agora_iso(), rotulo, tentativa,
                " ".join(os.path.basename(str(c)) if i < 2 else str(c)
                         for i, c in enumerate(cmd))))
            try:
                proc = subprocess.Popen(
                    cmd, cwd=cwd, env=env, stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                    errors="replace",
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            except OSError as e:
                saida["motivo"] = "não consegui iniciar ({})".format(e)
                self._diario("== fim · %s · %s" % (rotulo, saida["motivo"]))
                return saida
            self._proc = proc
            # Uma thread só DRENA o stdout pra uma fila; o laço principal
            # nunca fica preso num readline(). Era esse readline bloqueante
            # que segurava o «pare» do editor até o pipeline resolver falar.
            fila = queue.Queue()

            def drenar(saida_do_proc=proc.stdout):
                try:
                    for linha_lida in saida_do_proc:
                        fila.put(linha_lida)
                except (OSError, ValueError):
                    pass
                finally:
                    fila.put(None)          # fim do fluxo

            leitor = threading.Thread(target=drenar, daemon=True)
            leitor.start()
            ultimo = time.time()
            linhas_uteis = 0
            travou = False
            fim_do_fluxo = False
            while True:
                if self._pediram_cancelar():
                    self._cancel_event.set()
                    _processos.terminate_tree(proc)
                    leitor.join(timeout=1)
                    self._proc = None
                    saida["motivo"] = "cancelada"
                    self._diario("== fim · %s · cancelada" % rotulo)
                    return saida
                try:
                    linha = fila.get(timeout=0.1)
                except queue.Empty:
                    if fim_do_fluxo and proc.poll() is not None:
                        break
                    if time.time() - ultimo > STALL_S:
                        travou = True
                        _processos.terminate_tree(proc)
                        break
                    continue
                if linha is None:
                    fim_do_fluxo = True
                    continue
                if linha:
                    ultimo = time.time()
                    linhas_uteis += 1
                    self._diario(linha.rstrip("\r\n"))
                    t = linha.strip()
                    m = t.split(" ", 1)
                    if m[0] == "PROGRESS" and len(m) > 1:
                        self._progresso_pipeline(rotulo, m[1])
                    elif m[0] == "FONTE" and len(m) > 1:
                        try:
                            self._evento_fonte(json.loads(m[1]))
                        except json.JSONDecodeError:
                            pass
                    elif m[0] == "XML" and len(m) > 1:
                        saida["xmls"].append(m[1].strip())
                    elif m[0] == "RESUMO" and len(m) > 1:
                        try:
                            saida["resumo"] = json.loads(m[1])
                        except json.JSONDecodeError:
                            pass
                    elif m[0] == "VAOS" and len(m) > 1:
                        # wp5g/G2: o diretor diz em número quais vãos ficaram
                        # vazios quando NENHUM foi preenchido (não há plano nem
                        # balanço para ler); é isso que vira o gesto «completar».
                        try:
                            saida["vaos"] = json.loads(m[1])
                        except json.JSONDecodeError:
                            pass
                    elif m[0] == "ERRO" and len(m) > 1:
                        saida["erro"] = m[1].strip()
            leitor.join(timeout=1)
            self._proc = None
            self._diario("== fim · %s · código %s%s" % (
                rotulo, proc.returncode,
                " · sem progresso por {} min".format(STALL_S // 60) if travou else ""))
            if travou:
                saida["motivo"] = "sem progresso por {} min".format(STALL_S // 60)
                continue                                     # retentativa
            if proc.returncode == 0:
                saida["ok"] = True
                return saida
            saida["motivo"] = "terminou com código {}".format(proc.returncode)
            if tentativa == 1 and linhas_uteis == 0:
                continue                                     # morreu na largada → 1 retry
            return saida
        return saida

    def _progresso_pipeline(self, rotulo, resto):
        pedacos = resto.split(" ", 1)
        par = pedacos[0].split("/")
        try:
            feitos, total = int(par[0]), int(par[1])
        except (ValueError, IndexError):
            feitos, total = 0, 0
        detalhe = pedacos[1] if len(pedacos) > 1 else ""
        # `atual` é o NOME DO ARQUIVO da vez; o elo já está em estado.fase.
        # Repetir o rótulo aqui é o que produzia «Decupando movimento ·
        # movimento (14/62)» no cartão da fila.
        self._progresso(feitos, total, "", detalhe)

    def _etapa_movimento(self):
        p = self.plano
        if not p["etapas"].get("movimento"):
            return True
        est = p["estado"]
        est["fase"] = "movimento"
        workdir = self._workdir
        os.makedirs(workdir, exist_ok=True)
        marcados_fala = _itens_marcados_fala(p, self._itens)
        ids_fala = {_norm_midia(item.get("caminho")) for item in marcados_fala}
        opt_in_fala = bool(p.get("movimento_nas_falas"))
        fonte_selecao = _fonte_selecao_timeline(p) is not None
        if fonte_selecao:
            # D27: marcar Fala junto não retira da análise visual os trechos
            # que o editor escolheu como origem desta fila.
            candidatos = list(self._itens)
            p["saidas"]["movimento_fala_pulados"] = []
        elif opt_in_fala:
            candidatos = list(marcados_fala)
            p["saidas"]["movimento_fala_pulados"] = []
        else:
            candidatos = [item for item in self._itens
                           if _norm_midia(item.get("caminho")) not in ids_fala]
            p["saidas"]["movimento_fala_pulados"] = [
                item["caminho"] for item in marcados_fala]
            # wp7e/E1: quem o movimento pula por ser fala diz isso na própria
            # linha da lista («pulado: só fala») em vez de ficar «esperando»
            # uma análise que nunca vem.
            for item in marcados_fala:
                self._por_arquivo(
                    os.path.basename(item["caminho"]))["movimento"] = "pulado_fala"
        # gate anti-originais: a análise de movimento só entra com PROXY pronto;
        # quem ficou sem proxy é listado no relatório, nunca analisado no bruto
        ready_by_original = {
            _norm_midia(row["original"]): row
            for row in _ready_sidecar.load_valid(
                self._proxy_ready_dir(), plan_id=self._proxy_ready_plan_id())
        }
        com_proxy, sem_proxy = [], []
        proxy_by_original = {}
        prontos_sidecar = 0
        vinculados_explicitos = 0
        pares_explicitos = {}
        proxies_usados = {}
        conflitos = set()
        for par in p.get("proxyPares") or []:
            if not isinstance(par, dict):
                continue
            original = str(par.get("original") or "")
            proxy = str(par.get("proxy") or "")
            chave_original = _norm_midia(original)
            chave_proxy = _norm_midia(proxy)
            if not chave_original or not chave_proxy:
                continue
            anterior = pares_explicitos.get(chave_original)
            if anterior and _norm_midia(anterior) != chave_proxy:
                conflitos.add(chave_original)
            dono = proxies_usados.get(chave_proxy)
            if dono and dono != chave_original:
                conflitos.add(dono)
                conflitos.add(chave_original)
            pares_explicitos[chave_original] = proxy
            proxies_usados[chave_proxy] = chave_original
        for item in candidatos:
            chave = _norm_midia(item["caminho"])
            ready = ready_by_original.get(chave)
            if ready is not None:
                com_proxy.append(item)
                proxy_by_original[chave] = ready["proxy"]
                prontos_sidecar += 1
                continue
            proxy_explicito = pares_explicitos.get(chave)
            if proxy_explicito and chave not in conflitos:
                adotado = _gerar.adotar_caminho(
                    item["caminho"], proxy_explicito, item.get("probe"),
                    "vinculo_premiere")
                if adotado is not None:
                    com_proxy.append(item)
                    proxy_by_original[chave] = str(adotado["proxy"])
                    vinculados_explicitos += 1
                    continue
            # Sem sidecar, apenas a rotina de adoção que sonda e confere o
            # candidato pode liberá-lo. Existência/nome sozinhos não bastam.
            adotado = _gerar.preparar_um(
                item["caminho"], item.get("probe"), "cpu")
            if (
                isinstance(adotado, dict)
                and adotado.get("status") == "ja_existia"
                and adotado.get("proxy")
            ):
                com_proxy.append(item)
                proxy_by_original[chave] = str(adotado["proxy"])
            else:
                sem_proxy.append(os.path.basename(item["caminho"]))
        # wp9: «Seguir sem proxy — avisado» é decisão EXPLÍCITA do editor
        # (nunca padrão): só com `semProxyAvisado` no plano o bruto entra na
        # análise — no original, mais lento — e o relatório diz isso.
        no_original = []
        if p.get("semProxyAvisado") is True and sem_proxy:
            por_nome = {os.path.basename(item["caminho"]): item for item in candidatos}
            for nome_sem in list(sem_proxy):
                item = por_nome.get(nome_sem)
                if item is None:
                    continue
                com_proxy.append(item)
                no_original.append(nome_sem)
                self._por_arquivo(nome_sem)["movimento"] = "no_original"
            sem_proxy = [n for n in sem_proxy if n not in no_original]
        p["saidas"]["movimento_no_original"] = no_original
        p["saidas"]["movimento_proxy_ready"] = prontos_sidecar
        p["saidas"]["movimento_proxy_vinculado"] = vinculados_explicitos
        p["saidas"]["movimento_sem_proxy"] = sem_proxy
        # wp7e/E1: o gate anti-original recusou estes — na lista do cartão eles
        # dizem «pulado: sem proxy», que é a verdade, em vez de «esperando».
        for nome_sem_proxy in sem_proxy:
            self._por_arquivo(nome_sem_proxy)["movimento"] = "sem_proxy"
        if not com_proxy:
            if marcados_fala and not opt_in_fala and not candidatos:
                motivo = _motivo_fala_pulada(len(marcados_fala))
            elif opt_in_fala and not marcados_fala:
                motivo = "nenhum arquivo de fala disponível para esta análise"
            else:
                motivo = "nenhum arquivo com proxy disponível para análise"
            p["saidas"]["resumo_movimento"] = {"pulado": motivo}
            return True
        manifest = _manifesto.gerar_manifest_pasta(com_proxy, p["destino"])
        # O gerador historico so reconhece o nome canonico ``*_Proxy.mov``.
        # Um sidecar ou adoção validada pode apontar para candidato legado
        # ``*_Proxy_1``; preserve esse caminho explícito para o gate
        # anti-original não deixar a análise cair silenciosamente no bruto.
        for clip in manifest.get("clipes") or []:
            proxy = proxy_by_original.get(_norm_midia(clip.get("original")))
            if proxy is not None:
                clip["proxy"] = proxy.replace("\\", "/")
            elif clip.get("nome") in no_original:
                # wp9: «sem proxy, avisado» = analisa o ORIGINAL. Um proxy que
                # existe no disco mas foi reprovado na conferência de sincronia
                # não pode voltar pela leitura do manifesto.
                clip["proxy"] = None
        # A sonda da etapa Manifesto ja mediu a verdade do lote. O manifesto
        # headless, porem, nasce com `sequencia: None` porque nao existe uma
        # timeline ativa para copiar. Sem fechar este fio, decupar_pipeline
        # conserva o default historico 5888x3312 do xml_acervo, mesmo quando
        # `saidas.formato` registra corretamente 3840x2160@29,97.
        formato = (p.get("saidas") or {}).get("formato") or {}
        if all(formato.get(k) for k in ("w", "h", "fps")):
            manifest["sequencia"] = {
                "w": int(formato["w"]), "h": int(formato["h"]),
                "fps": float(formato["fps"]), "par": 1.0, "fields": 0,
            }
        if opt_in_fala:
            manifest["origem_takes"] = "fala"
        # D27: as janelas da seleção viajam no manifesto (decupar_pipeline
        # honra `clipes[].janelas` sem flag nenhuma). NÃO passar
        # `--entrada-selecao`: o pipeline exige `--acervo` +
        # `--registrar-sem-ativar` junto, o que renomearia a entrega e
        # registraria o acervo duas vezes (a fila registra em
        # _registrar_acervo_fresco).
        try:
            _aplicar_janelas_da_selecao(manifest, p)
        except ValueError as exc:
            p["saidas"]["resumo_movimento"] = {"erro": str(exc)}
            return True
        est["itens"] = itens_progresso_movimento(manifest)
        self._progresso(0, len(est["itens"]), "movimento", "analisando fontes")
        man_path = os.path.join(workdir, "manifest_pasta.json")
        with open(man_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False)
        cmd = [sys.executable, os.path.join(REPO, "brain", "decupar_pipeline.py"),
               man_path, workdir]
        if opt_in_fala:
            cmd.extend(["--saida-prefixo", "MOVIMENTO_FALA"])
        r = self._rodar_pipeline("movimento", cmd, REPO)
        p["saidas"]["xmls"] = sorted(set(p["saidas"].get("xmls", []) + r["xmls"]))
        p["saidas"]["resumo_movimento"] = r["resumo"] or (
            {} if r["ok"] else {"erro": r["motivo"]})
        if not r["ok"] and r["motivo"] == "cancelada":
            return not self._abortar_se_cancelada()
        if r["ok"] and not opt_in_fala:
            self._registrar_acervo_fresco(
                os.path.join(workdir, "DECUPADO_OURO_manifest.json"))
        return True   # falha de decupagem não derruba a corrente: vai pro relatório

    # ---------------- elos da FILA AUTOMATIZADA (F5b)
    def _pasta_projeto(self):
        """Pasta de trabalho do PROJETO (_decupar/<projetoId>) — onde moram o
        vibe_projeto.json, o mapa de acervos e o resumo. Vem congelada no plano
        pela armação: bloco `resumo.pasta` ou, na falta, a pasta do vibe que o
        elo ideia recebe como 1º argumento posicional do diretor."""
        p = self.plano
        pasta = str((p.get("resumo") or {}).get("pasta") or "")
        if not pasta:
            args = (p.get("ideia") or {}).get("args") or []
            if args:
                pasta = os.path.dirname(os.path.abspath(str(args[0])))
        return pasta

    def _registrar_acervo_fresco(self, man_path):
        """Fio decupagem fresca → resumo/diretor headless: o manifest que o
        movimento deixou na pasta do LOTE entra no mapa `acervos` do
        vibe_projeto.json do PROJETO — é dali que resumo_evento_cli.coletar e
        editar/diretor.py (--acervo <nome>) leem. Caminho ABSOLUTO de
        propósito: fora da pasta do projeto, relativo viraria ponteiro
        pendurado (acervos._valor_caminho). `ativar=False` também de
        propósito: o ponteiro `decupagens.movimento` do projeto é da
        aterrissagem pelo painel (prepRegistrarDecupagens), nunca do headless.
        Falha aqui não derruba a corrente — vira relatório.

        Janela conhecida (herdada, L7 do review): o painel escreve o
        vibe_projeto.json sem participar da trava .lock do acervos.py; com o
        Premiere aberto durante a fila, um salvar do painel na mesma janela
        pode perder esta escrita (lost update). Não se resolve aqui —
        pendência de roteiro da F5a."""
        p = self.plano
        etapas = p.get("etapas") or {}
        if not (etapas.get("resumo") or etapas.get("ideia")):
            return   # sem elo consumidor, quem registra é a aterrissagem
        pasta = self._pasta_projeto()
        nome = str(p.get("nomeLote") or "").strip()
        if not pasta or not os.path.isdir(pasta) or not nome:
            p["saidas"]["acervo_fresco"] = {
                "erro": "sem a pasta do projeto ou o nome do lote, "
                        "a decupagem nova não entra no projeto"}
            self._salvar()
            return
        man_abs = os.path.abspath(man_path)
        if not os.path.exists(man_abs):
            p["saidas"]["acervo_fresco"] = {
                "erro": "a análise terminou sem deixar o arquivo de takes no disco"}
            self._salvar()
            return
        try:
            mapa = _acervos.ler_mapa(pasta)

            def _caminho_comparavel(valor):
                caminho = str(valor or "")
                if not os.path.isabs(caminho):
                    caminho = os.path.join(pasta, caminho)
                return os.path.normcase(os.path.abspath(os.path.normpath(caminho)))

            def _registro(candidato):
                chave = candidato.strip().casefold()
                for nome_mapa, manifesto in mapa.items():
                    if str(nome_mapa).strip().casefold() == chave:
                        return str(nome_mapa).strip(), manifesto
                return None, None

            nome_final = nome
            nome_mapa, manifesto_mapa = _registro(nome_final)
            if nome_mapa and _caminho_comparavel(manifesto_mapa) == \
                    _caminho_comparavel(man_abs):
                nome_final = nome_mapa
            elif nome_mapa:
                sufixo = 2
                while True:
                    candidato = "%s %d" % (nome, sufixo)
                    nome_mapa, manifesto_mapa = _registro(candidato)
                    if not nome_mapa:
                        nome_final = candidato
                        break
                    if _caminho_comparavel(manifesto_mapa) == \
                            _caminho_comparavel(man_abs):
                        nome_final = nome_mapa
                        break
                    sufixo += 1
            _acervos.registrar(pasta, nome_final, man_abs, ativar=False)
            p["saidas"]["acervo_fresco"] = {"ok": True, "nome": nome_final,
                                            "manifesto": man_abs}
        except Exception as e:   # disco cheio/só-leitura: dizer, nunca engolir
            p["saidas"]["acervo_fresco"] = {"erro": str(e)[:200]}
        self._salvar()

    def _etapa_resumo(self):
        """Elo `resumo` (26.d): resumo do evento em texto, DEPOIS da fala.
        Nunca derruba a corrente — sem chave/sem takes vira "pulado" com motivo
        leigo; erro vira relatório e a corrente segue pro elo ideia."""
        p = self.plano
        if not (p.get("etapas") or {}).get("resumo"):
            return True
        est = p["estado"]
        est["fase"] = "resumo"
        pasta = str((p.get("resumo") or {}).get("pasta") or "")
        if not pasta or not os.path.isdir(pasta):
            p["saidas"]["resumo_evento"] = {
                "pulado": "não achei a pasta de trabalho do projeto — "
                          "o resumo sai quando o painel abrir"}
            return True
        self._progresso(0, 4, "resumo", "lendo os takes decupados")
        cmd = [sys.executable, os.path.join(REPO, "brain", "resumo_evento_cli.py"),
               "--pasta", pasta]
        nome_acervo = str(p.get("nomeLote") or "").strip()
        if nome_acervo:
            cmd.extend(["--acervo", nome_acervo])
        # A fala fresca ainda mora no lote. Passe-a explicitamente em leitura:
        # copiar para o projeto poderia sobrescrever a fala de outro lote.
        man_fala = os.path.join(self._workdir, "DECUPADO_FALA_manifest.json")
        if os.path.exists(man_fala):
            cmd.extend(["--manifest-fala", man_fala])
        if "resumo" in self._retomada_elos:
            # «refazer resumo» é gesto explícito do editor: o CLI guarda o
            # resumo anterior e o reaproveitaria calado quando o material não
            # mudou — aqui o pedido é justamente escrever um novo.
            cmd.append("--forcar")
        r = self._rodar_pipeline("resumo", cmd, REPO)
        if not r["ok"] and r["motivo"] == "cancelada":
            return not self._abortar_se_cancelada()
        saida = self._saida_do_resumo(r)
        p["saidas"]["resumo_evento"] = saida
        self._salvar()
        return True

    @staticmethod
    def _sem_flag_com_valor(args, flag):
        """Remove uma flag de valor único sem deixar o valor órfão."""
        limpos, pular = [], False
        for arg in args:
            if pular:
                pular = False
                continue
            if arg == flag:
                pular = True
                continue
            limpos.append(arg)
        return limpos

    @staticmethod
    def _sem_acervo(args):
        """O acervo do elo ideia é SEMPRE o lote fresco desta corrente. Os args
        congelados vêm do molde do rodarDiretor, que emite um `--acervo` por
        nome marcado no painel; o diretor aceita repetição (action=append) e
        montaria com os DOIS acervos — pílula misturando material de outro
        lote em silêncio. Qualquer `--acervo` herdado é descartado aqui, com o
        valor par, antes de a corrente somar o dela."""
        return Corrente._sem_flag_com_valor(args, "--acervo")

    @staticmethod
    def _args_fonte_ideia(args, fonte, nome_lote):
        """Resolve a origem editorial congelada pelo painel.

        Compatibilidade: plano antigo sem ``fonte`` continua usando o acervo
        fresco desta corrente. Acervo existente e timeline nunca recebem o
        lote fresco por acidente.
        """
        fonte = fonte if isinstance(fonte, dict) else {}
        tipo = str(fonte.get("tipo") or "fila_decupagem")
        limpos = Corrente._sem_acervo([str(a) for a in args])
        limpos = Corrente._sem_flag_com_valor(limpos, "--timeline")
        if tipo == "acervo_existente":
            nome = str(fonte.get("acervo") or "").strip()
            return (limpos + ["--acervo", nome]) if nome else None
        if tipo == "selecao_timeline":
            caminho = str(fonte.get("timelinePath") or "").strip()
            if not caminho or int(fonte.get("timelineTotal") or 0) <= 0:
                return None
            limpos = Corrente._sem_flag_com_valor(limpos, "--fonte")
            return limpos + ["--fonte", "selecao", "--timeline", caminho]
        nome = str(nome_lote or "").strip()
        return (limpos + ["--acervo", nome]) if nome else None

    def _anexar_roteiro_fala_da_fila(self, ideia, args):
        """Materializa a dependência futura `fala -> ideia` dentro do lote.

        O painel congela apenas intenção/teto porque o manifesto ainda não
        existe no disparo. Aqui, depois do elo fala, o roteiro é criado e
        validado antes de qualquer Diretor. Falha é fechada: nenhuma ideia é
        gerada sem a fala solicitada.
        """
        contrato = ideia.get("falaDaFila") or {}
        if contrato.get("usar") is not True:
            return args

        p = self.plano
        recado = ("a fala desta fila não produziu um roteiro utilizável — "
                  "a ideia não foi gerada")
        if not (p.get("etapas") or {}).get("fala"):
            p["saidas"]["roteiro_fala_fila"] = {"pulado": recado}
            return None

        manifesto = os.path.join(self._workdir,
                                  "DECUPADO_FALA_manifest.json")
        try:
            teto = float(contrato.get("tetoS") or 0)
            if teto <= 0 or not os.path.exists(manifesto):
                raise ValueError("manifesto ou teto ausente")
            roteiro = _fala_auto.gerar_roteiro_auto(
                manifesto, teto, seed=int(contrato.get("seed") or 0))
            blocos = roteiro.get("blocos") if isinstance(roteiro, dict) else []
            if not blocos:
                raise ValueError("roteiro sem blocos")

            os.makedirs(self._workdir, exist_ok=True)
            caminho = os.path.join(self._workdir,
                                   "roteiro_fala_fila_auto.json")
            temporario = caminho + ".tmp"
            try:
                with open(temporario, "w", encoding="utf-8") as arquivo:
                    json.dump(roteiro, arquivo, ensure_ascii=False, indent=1)
                os.replace(temporario, caminho)
            finally:
                if os.path.exists(temporario):
                    os.remove(temporario)
        except Exception:
            p["saidas"]["roteiro_fala_fila"] = {"pulado": recado}
            return None

        p["saidas"]["roteiro_fala_fila"] = {
            "ok": True, "blocos": len(blocos), "tetoS": teto}
        args = self._sem_flag_com_valor(args, "--roteiro-fala")
        return args + ["--roteiro-fala", caminho]

    @staticmethod
    def _saida_do_resumo(r):
        """Mapeia o RESUMO do resumo_evento_cli pro contrato leigo do plano
        (ok/erro/pulado). O CLI nunca sai com código != 0 por falha de
        conteúdo; o estado vem no JSON."""
        resumo = r["resumo"] or {}
        estado = str(resumo.get("estado") or "")
        if not r["ok"]:
            return {"erro": "o resumo não terminou ({})".format(
                r.get("erro") or r["motivo"])}
        if estado in ("sem-takes", "sem-chave"):
            return {"pulado": str(resumo.get("recado") or resumo.get("motivo")
                                  or "sem material para resumir")}
        if estado == "pronto":
            return {"ok": True, "takes": int(resumo.get("takes_lidos") or 0)}
        if estado == "falhou":
            return {"erro": str(resumo.get("motivo") or "o resumo falhou")}
        return {"erro": "o resumo terminou sem confirmar resultado"}

    def _etapa_ideia(self):
        """Elo `ideia`: o diretor headless com os args CONGELADOS na armação
        (subconjunto FLAGS_IDEIA do rodarDiretor) + `--acervo <nomeLote>`
        acrescentado em runtime. Nada é plantado no projeto: os arquivos ficam
        inertes no disco e `aterrissagem.ideia = "pendente"` avisa o painel
        (F5c). Falha vira relatório; a corrente segue."""
        p = self.plano
        if not (p.get("etapas") or {}).get("ideia"):
            return True
        est = p["estado"]
        est["fase"] = "ideia"
        ideia = p.get("ideia") or {}
        args = self._sem_acervo([str(a) for a in (ideia.get("args") or [])])
        if not args:
            # «nunca gerar às cegas» (decisão 8): sem armação, nada é gerado.
            p["saidas"]["ideia"] = {
                "pulado": "a ideia não foi configurada — a fila nunca gera às "
                          "cegas: configure música, estilo e fala e rearme"}
            return True
        fonte = ideia.get("fonte") or {"tipo": "fila_decupagem"}
        tipo_fonte = str(fonte.get("tipo") or "fila_decupagem")
        if tipo_fonte == "fila_decupagem" and \
                (p.get("etapas") or {}).get("movimento") and \
                not (p["saidas"].get("acervo_fresco") or {}).get("ok"):
            p["saidas"]["ideia"] = {
                "pulado": "a decupagem de movimento deste lote não ficou "
                          "pronta — a ideia depende dela"}
            return True
        args = self._anexar_roteiro_fala_da_fila(ideia, args)
        if args is None:
            p["saidas"]["ideia"] = {
                "pulado": "a fala desta fila não produziu um roteiro utilizável — "
                           "a ideia não foi gerada"}
            self._salvar()
            return True
        nome = str(p.get("nomeLote") or "").strip()
        args = self._args_fonte_ideia(args, fonte, nome)
        if args is None:
            p["saidas"]["ideia"] = {
                "pulado": "a fonte dos vídeos da montagem não ficou pronta — "
                           "escolha novamente e rearme a fila"}
            self._salvar()
            return True
        self._progresso(0, 1, "ideia", "planejando os cortes")
        cmd = ([sys.executable, os.path.join(REPO, "brain", "editar", "diretor.py")]
               + args)
        r = self._rodar_pipeline("ideia", cmd, REPO)
        if not r["ok"] and r["motivo"] == "cancelada":
            return not self._abortar_se_cancelada()
        if r["ok"]:
            xml = r["xmls"][0] if r["xmls"] else ""
            p["saidas"]["ideia"] = {
                "ok": True,
                "pasta": args[1] if len(args) > 1 else "",
                "xml": xml,
                # o diretor grava o JSON de clipes irmão do XML — é ele que a
                # aterrissagem aplica na sequência nova
                "clipsPath": (xml[:-4] + "_clips.json")
                             if xml.lower().endswith(".xml") else "",
                "resumo": r["resumo"] or {},
            }
            p.setdefault("aterrissagem", {})["ideia"] = "pendente"
        else:
            falhou = {
                "erro": r.get("erro") or "a geração não terminou ({})".format(r["motivo"])}
            vaos = r.get("vaos") if isinstance(r.get("vaos"), dict) else None
            if vaos:
                # wp5g/G2: falhou POR FALTA DE MATERIAL nos vãos — o cartão não
                # mostra texto cru, mostra «faltaram N vãos» com «completar com…»
                indices = [int(i) for i in (vaos.get("vazios") or [])][:60]
                falhou["vaosVazios"] = len(indices)
                falhou["vaosIndices"] = indices
                falhou["vaosTotal"] = int(vaos.get("total") or len(indices))
            p["saidas"]["ideia"] = falhou
        self._salvar()
        return True

    def _livro_marcar(self, pasta, lote, arquivos, estado, erro="", rotulo=""):
        """Estado por fonte no livro de falas (import tardio; nunca derruba a fila)."""
        try:
            from brain.falas import livro as _livro
            _livro.marcar(pasta, lote, arquivos, estado, erro=erro, rotulo=rotulo)
        except Exception as exc:  # o livro é aditivo: a fila não para por ele
            print("AVISO livro de falas: %s" % exc, flush=True)

    def _etapa_fala(self):
        p = self.plano
        if not p["etapas"].get("fala"):
            return True
        est = p["estado"]
        est["fase"] = "fala"
        venv_py = resolver_python_narrativa(REPO)
        if not venv_py or not os.path.exists(venv_py):
            p["saidas"]["resumo_fala"] = {
                "indisponivel": "componente de fala não instalado nesta máquina"}
            return True
        sel = p.get("fala") or {}
        if sel.get("modo") == "selecao":
            itens = _itens_fala(p, self._itens)
        else:
            itens = list(self._itens)
        if not itens:
            p["saidas"]["resumo_fala"] = {"pulado": "nenhum arquivo selecionado"}
            return True
        workdir = self._workdir
        os.makedirs(workdir, exist_ok=True)
        manifest = _manifesto.gerar_manifest_pasta(itens, p["destino"])
        try:
            _aplicar_janelas_da_selecao(manifest, p)
        except ValueError as exc:
            p["saidas"]["resumo_fala"] = {"erro": str(exc)}
            return True
        man_path = os.path.join(workdir, "manifest_fala.json")
        with open(man_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False)
        cmd = [venv_py, os.path.join(REPO, "brain", "narrativa", "pipeline_narrativa.py"),
               man_path, workdir]
        # wp7e/E1: a fala não emite evento por arquivo (o pipeline dela conta
        # etapas, não fontes) — então o que dá pra dizer com honestidade é
        # «esperando a fala» antes e o veredito depois, arquivo a arquivo.
        nomes_fala = [os.path.basename(item["caminho"]) for item in itens]
        for nome_fala in nomes_fala:
            self._por_arquivo(nome_fala)["fala"] = "na_fila"
        # FALAS (spec 26/08 §4.9): a fala da fila entra no livro de falas do projeto —
        # `na_fila` antes, o pipeline publica `ok` (--livro), a corrente marca `erro`.
        pasta_livro = str((p.get("resumo") or {}).get("pasta") or "")
        lote_livro = os.path.basename(os.path.abspath(workdir))
        if pasta_livro and os.path.isdir(pasta_livro):
            rotulo_livro = (str(p.get("nomeLote") or "").strip() or lote_livro) + " · fila"
            cmd += ["--livro", pasta_livro, "--livro-lote", lote_livro, "--livro-rotulo", rotulo_livro]
            self._livro_marcar(pasta_livro, lote_livro, [i["caminho"] for i in itens], "na_fila",
                               rotulo=rotulo_livro)
        self._salvar()
        r = self._rodar_pipeline("fala", cmd, REPO)
        for nome_fala in nomes_fala:
            self._por_arquivo(nome_fala)["fala"] = "ok" if r["ok"] else "erro"
        if pasta_livro and os.path.isdir(pasta_livro) and not r["ok"]:
            self._livro_marcar(pasta_livro, lote_livro, [i["caminho"] for i in itens], "erro", r["motivo"])
        p["saidas"]["xmls"] = sorted(set(p["saidas"].get("xmls", []) + r["xmls"]))
        p["saidas"]["resumo_fala"] = r["resumo"] or ({} if r["ok"] else {"erro": r["motivo"]})
        if not r["ok"] and r["motivo"] == "cancelada":
            return not self._abortar_se_cancelada()
        return True

    def _relatorio(self):
        p = self.plano
        por = p["estado"]["porArquivo"]
        # A geração e o AME podem terminar quase juntos: uma promoção que tomou
        # lock transitório deixa uma falha histórica no plano, embora o proxy
        # final já esteja inteiro no disco. Revalida o candidato (não basta
        # existir) e só então substitui a fotografia antiga pela verdade final.
        contingencia = p["saidas"].setdefault("contingencia", [])
        for item in self._itens:
            nome = os.path.basename(item.get("caminho") or "")
            fa = por.setdefault(nome, {})
            if fa.get("proxy") in ("ok", "ja_existia"):
                continue
            adotado = _gerar.adotar_existente(
                item.get("caminho"), item.get("probe"),
                fa.get("proxy_via") or "cpu")
            if not isinstance(adotado, dict) or adotado.get("status") != "ja_existia":
                continue
            fa["proxy"] = "ja_existia"
            fa.pop("motivo", None)
            if adotado.get("avisos"):
                fa["proxy_avisos"] = "; ".join(adotado["avisos"])
            contingencia[:] = [n for n in contingencia if n != nome]
        copiados = sum(1 for v in por.values() if v.get("copia") in ("ok", "ja_existia"))
        prox_ok = sum(1 for v in por.values() if v.get("proxy") in ("ok", "ja_existia"))
        p["relatorio"] = {
            "geradoEm": _agora_iso(),
            "copiados": copiados,
            "proxies": prox_ok,
            "contingencia": list(p["saidas"].get("contingencia", [])),
            "ilegiveis": list(p["saidas"].get("ilegiveis", [])),
            "xmls": list(p["saidas"].get("xmls", [])),
            "falhas": {n: v.get("motivo", "") for n, v in por.items()
                       if v.get("copia") == "falha" or v.get("proxy") in ("falha", "divergente")},
            "avisos_proxy": {n: v["proxy_avisos"] for n, v in por.items()
                             if v.get("proxy_avisos")},
        }
        # a fila termina verde, mas o que falhou no fim continua dito em voz
        # alta — no estado (que o cartão lê) e no relatório (que o pouso lê)
        pendencias = self._pendencias()
        p["estado"]["pendencias"] = pendencias
        p["relatorio"]["pendencias"] = [dict(x) for x in pendencias]

    def _pendencias(self):
        """O que ficou faltando numa fila que TERMINOU (C2 do wp7c).

        Resumo e ideia não derrubam a corrente: o material principal já está
        pronto e refazer só o pedaço que falhou é barato. Por isso a fila
        termina «concluída», mas com o recado do que ficou de fora — em vez do
        verde liso que escondia o erro."""
        etapas = self.plano.get("etapas") or {}
        saidas = self.plano.get("saidas") or {}
        onde = {"resumo": "resumo_evento", "ideia": "ideia"}
        faltando = []
        for elo in ELOS_REFAZIVEIS:
            if not etapas.get(elo):
                continue
            saida = saidas.get(onde[elo]) or {}
            if elo == "ideia":
                vazios, indices = self._vaos_vazios_da_ideia(saida)
                if vazios:
                    faltando.append({
                        "elo": "ideia", "tipo": "vaos", "vaos": vazios,
                        "indices": indices,
                        "motivo": "ideia com {} {}".format(
                            vazios, "vão vazio" if vazios == 1 else "vãos vazios")})
                    continue
            motivo = str(saida.get("erro") or "")
            if motivo:
                faltando.append({"elo": elo, "motivo": motivo})
        return faltando

    @staticmethod
    def _vaos_vazios_da_ideia(saida):
        """wp5g/G2: quantos vãos ficaram VAZIOS -> (quantidade, números).

        Dois caminhos, um recado. (1) A ideia SAIU com buracos declarados: nada
        falhou e nada foi inventado (wp5f/F4), o balanço vem no RESUMO do
        diretor (`opcoes[*].balanco`). (2) A ideia NÃO saiu porque nenhum vão
        pôde ser preenchido: aí não há plano nem balanço, e o número vem da
        linha VAOS do diretor (wp5g). Nos dois casos a fila termina «com
        pendência» e o cartão oferece «completar com…» — nunca texto cru.
        Plano antigo, sem balanço nem VAOS, não ganha pendência nenhuma."""
        if not isinstance(saida, dict):
            return 0, []
        if saida.get("erro"):
            indices = [int(i) for i in (saida.get("vaosIndices") or [])]
            quantos = int(saida.get("vaosVazios") or len(indices))
            return (quantos, indices) if quantos else (0, [])
        if not saida.get("ok"):
            return 0, []
        opcoes = (saida.get("resumo") or {}).get("opcoes")
        maior, numeros = 0, []
        for opcao in opcoes if isinstance(opcoes, list) else []:
            if not isinstance(opcao, dict):
                continue
            vazios = (opcao.get("balanco") or {}).get("vaos_vazios")
            if isinstance(vazios, list) and len(vazios) > maior:
                maior = len(vazios)
                numeros = [int(i) for i in vazios][:60]
        return maior, numeros

    def _filtro_da_retomada(self):
        """Quais elos esta rodada tem permissão de rodar (C3 do wp7c).

        `plano.retomada = {"elos": [...]}` é o que o botão «refazer resumo»
        grava antes de acordar a corrente. Nome que não seja de elo refazível
        é ignorado; se não sobrar nenhum, a retomada é a completa de sempre."""
        pedido = self.plano.get("retomada")
        if not isinstance(pedido, dict):
            return ()
        elos = pedido.get("elos")
        if not isinstance(elos, (list, tuple)):
            return ()
        pedidos = {str(nome) for nome in elos}
        return tuple(nome for nome in ELOS_REFAZIVEIS if nome in pedidos)

    def _elos_a_remedir(self, nomes):
        """Retomada NÃO recarimba elo que já trabalhou de verdade.

        Os elos ok re-rodam pulando o que está pronto — em segundos — e
        recarimbá-los apagaria a medição real («decupagem menos de 1 min»
        pra uma análise de 40 min: número falso pro editor que compara com
        o tempo manual dele). Remede só quem re-roda de verdade: elo sem
        carimbo completo (nunca rodou, ou caiu no meio), o elo em que a
        rodada anterior parou (erro/cancelada — é o último carimbado quando
        a fase não chegou a «concluida») e elo headless cuja saída anterior
        foi erro/pulado/indisponível."""
        p = self.plano
        tempos = p.get("tempos") or {}
        saidas = p.get("saidas") or {}
        fase = str((p.get("estado") or {}).get("fase") or "")
        interrompido = ""
        if fase != "concluida":
            for nome in nomes:
                if (tempos.get(nome) or {}).get("inicio"):
                    interrompido = nome

        def ruim(chave):
            s = saidas.get(chave) or {}
            return bool(s.get("erro") or s.get("pulado") or s.get("indisponivel"))

        ruins = {"movimento": ruim("resumo_movimento"),
                 "fala": ruim("resumo_fala"),
                 "resumo": ruim("resumo_evento"),
                 "ideia": ruim("ideia")}
        out = set()
        for nome in nomes:
            carimbo = tempos.get(nome) or {}
            if not (carimbo.get("inicio") and carimbo.get("fim")):
                out.add(nome)
            elif nome == interrompido or ruins.get(nome):
                out.add(nome)
        return out

    # ---------------- laço principal
    def executar(self) -> int:
        p = self.plano
        if corrente_viva(p) and int(p.get("pid") or 0) != os.getpid():
            sys.stderr.write("ja existe uma corrente viva neste plano\n")
            return 3
        p["pid"] = os.getpid()
        p.setdefault("estado", {}).setdefault("porArquivo", {})
        p["estado"].setdefault("fase", "criado")
        p["estado"]["erro"] = None
        # recibo da parada anterior zera quando esta rodada começa (e a chave
        # já nasce aqui: o _hb_loop serializa o plano em outra thread, e criar
        # chave de topo no meio do json.dump mataria o heartbeat)
        p["estado"]["paradaEm"] = None
        p["estado"]["pendencias"] = []
        # filtro do «refazer etapa»: lido antes do heartbeat nascer, para a
        # chave já existir quando outra thread serializar o plano
        p.setdefault("retomada", None)
        self._retomada_elos = self._filtro_da_retomada()
        p.setdefault("hashes", {})
        p.setdefault("saidas", {})
        p.setdefault("aterrissagem", {"estado": "pendente"})
        # Tempos MEDIDOS (pedido do dono): quando a corrente começou de fato.
        # setdefault preserva o primeiro início através de retomadas — o
        # «começou às» do painel é o da primeira rodada, não o do último retry.
        p.setdefault("iniciadoEm", _agora_iso())
        self._salvar()
        hb = threading.Thread(target=self._hb_loop, daemon=True)
        hb.start()
        # o vigia do «pare» nasce junto do heartbeat e morre com ele
        vigia = threading.Thread(target=self._vigia_cancel, daemon=True)
        vigia.start()
        try:
            ordem = (("copiar", self._etapa_copiar),
                     ("manifesto", self._etapa_manifesto),
                     ("proxies", self._etapa_proxies),
                     ("movimento", self._etapa_movimento),
                     ("fala", self._etapa_fala),
                     ("resumo", self._etapa_resumo),
                     ("ideia", self._etapa_ideia))
            # Carimbo inicio/fim por elo — inclusive falha (fim no finally) e
            # elo pulado (duração ~zero). É só medição do que JÁ passou, pro
            # editor comparar com o tempo dele; nunca vira estimativa. Sob a
            # trava: o _hb_loop serializa o plano em outra thread e um dict
            # mudando de tamanho no meio do json.dump mataria o heartbeat.
            tempos = p.setdefault("tempos", {})
            # «refazer etapa»: os elos de fora do filtro nem são visitados —
            # as saídas e as medições deles ficam exatamente como estavam
            a_rodar = [nome for nome, _ in ordem
                       if not self._retomada_elos or nome in self._retomada_elos]
            remedir = self._elos_a_remedir(a_rodar)
            for nome, etapa in ordem:
                if nome not in a_rodar:
                    continue
                # elo corrente: é ele que vai no recibo «parou em X» (wp7a A6)
                self._elo_atual = nome
                # relógio e réguas do elo nascem aqui (wp7b): «decorrido» é o
                # desta rodada, e a régua de bytes é só do backup
                self._elo_inicio = time.monotonic()
                self._lote = None
                medir = nome in remedir
                if medir:
                    with self._trava:
                        tempos[nome] = {"inicio": _agora_iso()}
                try:
                    ok = etapa()
                finally:
                    if medir:
                        with self._trava:
                            tempos[nome]["fim"] = _agora_iso()
                if not ok:
                    self._relatorio()
                    self._salvar()
                    return 1 if p["estado"]["fase"] == "erro" else 2
            p["estado"]["fase"] = "concluida"
            self._relatorio()
            self._salvar()
            return 0
        finally:
            self._parar_hb.set()
            # o pedido de «refazer etapa» vale por uma rodada só: deixá-lo no
            # plano faria a próxima retomada pular tudo de novo
            p["retomada"] = None
            self._salvar()


# ------------------------------------------------------------------ CLI
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Corrente da Preparação automática")
    ap.add_argument("--plano", help="caminho do corrente.json")
    ap.add_argument("--status", action="store_true", help="imprime o plano e sai")
    ap.add_argument("--listar", help="lista vídeos da pasta (JSON) e sai")
    ap.add_argument("--formato", help="mede o formato dominante da pasta (JSON) e sai")
    ap.add_argument("--reconferir",
                    help="reconfere o backup pelo backup_manifest.json da pasta (JSON) e sai")
    ap.add_argument("--proxies-camera",
                    help="cobertura de proxies da pasta (câmera + já gerados; JSON) e sai")
    ap.add_argument("--proxies-em", default="",
                    help="pasta de proxies apontada pelo editor (usada com --proxies-camera)")
    ap.add_argument("--proxies-lista", default="",
                    help="JSON {originais:[...], pares:[{original,proxy}]}: material que não "
                         "mora numa pasta (bin do Premiere), usado com --proxies-camera")
    args = ap.parse_args(argv)

    if args.proxies_camera:
        # Etapa 2 «Proxies» da aba Produzir: só LEITURA de disco — nada é
        # copiado, gerado ou anexado aqui. Quem vincula é o painel, pelo
        # attachProxy do Premiere, depois de o editor ver a lista de pares.
        if args.proxies_lista:
            # WP4b: a bin do Premiere como material — a lista de originais e os
            # proxies anexados vêm do painel; a pasta é só a casa do lote
            with open(args.proxies_lista, "r", encoding="utf-8") as f:
                lista = json.load(f) or {}
            saida = _proxies_camera.cobertura_de_lista(
                lista.get("originais") or [], lista.get("pares") or [], args.proxies_em)
        else:
            saida = _proxies_camera.cobertura(args.proxies_camera, args.proxies_em)
        print(json.dumps(saida, ensure_ascii=False))
        return 0

    if args.reconferir:
        # «Conferir o backup de novo» (decisão 26.b): audita o material contra o
        # manifesto gravado na cópia — sem cartão, sem plano, sem rede. O motor
        # existe desde a Preparação (conferir_backup.reconferir_do_manifesto);
        # o que faltava era esta porta pro painel.
        try:
            resultado = _conferir_backup.reconferir_do_manifesto(args.reconferir)
        except (OSError, ValueError):
            sys.stderr.write(
                "Não achei o registro do backup nesta pasta. Ele é gravado quando "
                "o backup do cartão é conferido pela primeira vez.\n")
            return 2
        print(json.dumps(resultado, ensure_ascii=False))
        return 0
    if args.listar:
        print(json.dumps(_listar.listar_origem(args.listar), ensure_ascii=False))
        return 0
    if args.formato:
        # o painel usa isto quando o plano é antigo (sem saidas.formato) e o
        # host não sabe a resolução da bin — amostra basta pro formato dominante
        itens = []
        for a in _listar.listar_origem(args.formato)[:12]:
            probe = _manifesto.sondar(a["caminho"])
            if probe:
                itens.append({"probe": probe})
        print(json.dumps(Corrente._formato_dominante(itens), ensure_ascii=False))
        return 0
    if not args.plano:
        ap.error("--plano ou --listar é obrigatório")
    if args.status:
        print(json.dumps(carregar_plano(args.plano), ensure_ascii=False))
        return 0
    return Corrente(args.plano).executar()


if __name__ == "__main__":
    sys.exit(main())
