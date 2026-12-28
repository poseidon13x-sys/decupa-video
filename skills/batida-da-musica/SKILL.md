---
name: batida-da-musica
description: Lê a batida de uma música sem IA e sem gastar token. Devolve BPM, primeira batida, drop, seções e viradas para cortar no ritmo. Use quando pedirem BPM, tempo dos cortes, onde cai o drop, lista de cortes na batida ou marcadores de música.
---

# Batida da música (DECUPA.VIDEO)

Roda no computador, com `numpy` e `ffmpeg`. Não envia o áudio a lugar nenhum.

Rode de dentro da pasta `painel` do DECUPA.VIDEO, com o Python que o INSTALAR.md criou:

```
python brain/editar/analisar_trilha.py "MUSICA.wav" --completa
```

A última linha é um JSON.

| Campo | O que é |
| --- | --- |
| `sugestao` | BPM em número inteiro |
| `oitavas` | Metade e dobro do BPM. Se o corte ficou lento ou rápido demais, a resposta costuma estar aqui |
| `fase_s` | Segundo da primeira batida |
| `drop_s` | Segundo do maior salto de energia |
| `secoes` | Antes do drop, drop e final |
| `fills` | Compassos com virada mais forte |
| `batida_confiavel` | `false` quer dizer: não use a grade sem a pessoa conferir |

Para listar os cortes: `corte = fase_s + n * 60 / BPM`. Para cortar a cada compasso, use `n` de 4 em 4.

Se a pessoa já sabe o BPM, trave com `--bpm-travado 128`.

## Limites

- Metade e dobro do BPM se confundem. Mostre as opções em `oitavas` e deixe a pessoa escolher.
- Música sem percussão marcada pode sair com `batida_confiavel: false`.
- O drop é uma sugestão. Confira no ouvido.
