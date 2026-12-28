"""Pacote editar do brain — resolucao explicita para o runtime empacotado (UXP).

Torna `brain.editar` um pacote Python explicito (em vez de depender de namespace
implicito PEP420), removendo qualquer ambiguidade de resolucao quando o runtime
embutido (python-3.12.10 embeddable) executa `brain/editar/livre.py` isolado,
com sys.path contendo somente o runtime do pacote.
"""
