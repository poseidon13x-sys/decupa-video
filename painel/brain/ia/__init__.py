# -*- coding: utf-8 -*-
"""IA comum do motor — um só lugar para falar com a OpenRouter e com o Jev.

Módulos:
  - `chaves`     — lê chaves de API (ambiente → `.env` da raiz), nunca imprime valor;
  - `esquema`    — validador mínimo de JSON Schema (o `jsonschema` não está nos locks);
  - `openrouter` — cliente de chat (`corpo`, `chat`, `chat_json`) com a política da fala;
  - `json_solto` — leitura tolerante de JSON devolvido por IA + um pedido de reparo;
  - `jev`        — juiz `typesafe/jev-1.13` (`/api/alpha/decisions`) com cache e reserva;
  - `catalogo`   — catálogo de modelos (semente embutida + atualização pela API);
  - `grupos_fala`— agrupamento de retakes pronto para o pipeline da narrativa.

Nada aqui importa torch, numpy ou o pipeline pesado: só biblioteca padrão.
"""
