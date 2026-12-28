import json
import math
import os
from copy import deepcopy

_DIR = os.path.dirname(__file__)
with open(os.path.join(_DIR, "presets.json"), encoding="utf-8") as f:
    _DATA = json.load(f)

PRESET_KEYS = list(_DATA["presets"].keys())

PERFIL_DECUPAGEM_SCHEMA = 1
_CAMPOS_PROTEGIDOS = {"modo", "flow_scale", "flow_step"}


class ErroPerfilDecupagem(ValueError):
    """Perfil inválido ou pertencente a outro projeto."""


def _aplicar_deltas(preset, deltas):
    if not isinstance(deltas, dict):
        raise ErroPerfilDecupagem("os ajustes do perfil precisam ser um objeto")
    for campo, valor in deltas.items():
        if campo in _CAMPOS_PROTEGIDOS:
            raise ErroPerfilDecupagem(
                f"o perfil não pode alterar '{campo}'; esse campo pertence ao preset base")
        if campo not in preset:
            raise ErroPerfilDecupagem(f"o perfil trouxe um ajuste desconhecido: '{campo}'")
        base = preset[campo]
        if isinstance(base, bool):
            if not isinstance(valor, bool):
                raise ErroPerfilDecupagem(f"o ajuste '{campo}' precisa ser verdadeiro ou falso")
        elif isinstance(base, (int, float)):
            if isinstance(valor, bool) or not isinstance(valor, (int, float)):
                raise ErroPerfilDecupagem(f"o ajuste '{campo}' precisa ser numérico")
            if not math.isfinite(float(valor)) or float(valor) < 0:
                raise ErroPerfilDecupagem(f"o ajuste '{campo}' precisa ser finito e não negativo")
            if isinstance(base, int) and not isinstance(base, bool):
                if isinstance(valor, float) and not valor.is_integer():
                    raise ErroPerfilDecupagem(f"o ajuste '{campo}' precisa ser inteiro")
                valor = int(valor)
        else:
            raise ErroPerfilDecupagem(f"o campo '{campo}' não aceita calibração")
        preset[campo] = valor

    minimo = preset.get("min_segment")
    alvo = preset.get("target_segment")
    maximo = preset.get("max_segment")
    if minimo is not None and alvo is not None and maximo is not None:
        if not (minimo <= alvo <= maximo):
            raise ErroPerfilDecupagem(
                "os ajustes de duração precisam manter mínimo <= alvo <= máximo")
    return preset


def load_preset(nome, variante=None, deltas=None):
    """Carrega um preset por nome. Se 'variante' (evento) for dado, sobrepoe os
    campos definidos na variante sobre o preset base. ``deltas`` é uma camada
    efêmera por projeto: nunca modifica o JSON global nem `_DATA`."""
    if nome not in _DATA["presets"]:
        raise KeyError(f"preset desconhecido: {nome}")
    p = dict(_DATA["presets"][nome])
    if variante:
        delta = _DATA["variantes_evento"].get(variante, {})
        p.update(delta)
    if deltas is not None:
        _aplicar_deltas(p, deltas)
    return p


def normalizar_perfil_decupagem(perfil, projeto_id=None):
    """Valida o contrato F13a e devolve uma cópia sem estado compartilhado.

    O vínculo exato com ``projeto_id`` é a trava contra carregar o estilo de um
    projeto depois de o editor trocar de projeto no painel.
    """
    if not isinstance(perfil, dict):
        raise ErroPerfilDecupagem("o perfil de decupagem precisa ser um objeto")
    if perfil.get("schema") != PERFIL_DECUPAGEM_SCHEMA:
        raise ErroPerfilDecupagem("a versão do perfil de decupagem não é reconhecida")
    perfil_id = str(perfil.get("id") or "").strip()
    dono = str(perfil.get("projeto_id") or "").strip()
    revisao = perfil.get("revisao")
    if not perfil_id or not dono:
        raise ErroPerfilDecupagem("o perfil precisa informar id e projeto_id")
    if isinstance(revisao, bool) or not isinstance(revisao, int) or revisao < 1:
        raise ErroPerfilDecupagem("a revisão do perfil precisa ser um inteiro a partir de 1")
    if perfil.get("preset_base") != "bruto":
        raise ErroPerfilDecupagem("o perfil de decupagem precisa partir do preset 'bruto'")
    if projeto_id is not None and dono != str(projeto_id):
        raise ErroPerfilDecupagem(
            "este perfil pertence a outro projeto; nenhum ajuste foi aplicado")

    deltas = deepcopy(perfil.get("deltas"))
    if not isinstance(deltas, dict) or not deltas:
        raise ErroPerfilDecupagem("o perfil precisa guardar ao menos um ajuste em deltas")
    # A própria aplicação é a validação central de campos, tipos e relações.
    load_preset("bruto", deltas=deltas)
    normalizado = {
        "schema": PERFIL_DECUPAGEM_SCHEMA,
        "id": perfil_id,
        "projeto_id": dono,
        "revisao": revisao,
        "preset_base": "bruto",
        "deltas": deltas,
    }
    if isinstance(perfil.get("avaliacao"), dict):
        normalizado["avaliacao"] = deepcopy(perfil["avaliacao"])
    return normalizado
