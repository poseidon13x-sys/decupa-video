"""Compatibilidade para instalações que importavam o módulo pelo caminho antigo.

O módulo canônico vive em :mod:`brain.acervo_selecao`. Este arquivo só reexporta
a mesma API para que uma atualização não quebre chamadas já distribuídas.
"""

from brain.acervo_selecao import *  # noqa: F401,F403
