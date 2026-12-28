---
name: proxies-em-lote
description: Gera proxies leves de vários vídeos de uma vez, sem IA, com a placa de vídeo quando houver. Use quando pedirem proxy, versão leve dos brutos ou quando o Premiere estiver travando com 4K, 6K ou H.265.
---

# Proxies em lote (DECUPA.VIDEO)

1. Faça um arquivo de texto UTF-8 com o caminho completo de um vídeo por linha.
2. De dentro da pasta `painel`, com o Python do INSTALAR.md:

```
python -m brain.proxies.gerar --lista lista.txt --escala metade --codec h264
```

`--escala` aceita `original`, `metade` e `quarto`. `--codec` aceita `h264` ou `prores`.

Os proxies saem numa pasta `Proxies` ao lado dos originais, com o final `_Proxy`. Avise a pessoa antes, porque isso ocupa espaço no HD dela. Os originais não mudam.

A última linha começa com `RESUMO` e diz quantos ficaram prontos e quais falharam. Repita à pessoa as falhas, com o motivo.

No Premiere, a fila da aba Produzir faz isso e já anexa os proxies. Fora do painel, a pessoa anexa pela bin: botão direito, **Proxy > Anexar proxies**.
