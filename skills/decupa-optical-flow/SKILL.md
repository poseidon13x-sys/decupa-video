---
name: decupa-optical-flow
description: Decupa brutos de vídeo por optical flow, sem IA e sem gastar token. Acha takes de movimento contínuo, mede solavanco, tremor e engasgo, apara o in/out e gera XML para Premiere ou DaVinci com trilhas ouro, dúvida e lixo. Use quando pedirem para decupar brutos, achar os melhores takes, tirar solavanco, escolher in e out ou separar movimento suave de câmera tremida. Traz uma segunda etapa opcional com IA de visão barata para achar lixeira, fio, equipe no quadro e outros problemas de conteúdo.
---

# Decupagem por optical flow (DECUPA.VIDEO)

O trabalho tem duas etapas. A primeira resolve a maior parte e não usa IA.

| Etapa | O que faz | Custo |
| --- | --- | --- |
| 1. Optical flow | Mede o movimento, acha os takes, dá nota, barra solavanco e apara in/out | Zero token, roda no computador |
| 2. Visão por IA (opcional) | Olha os takes escolhidos e barra problema de conteúdo | Centavos, com a chave da própria pessoa |

## Antes de rodar

1. Confira `python --version` (3.10 ou mais novo), `ffmpeg -version` e `ffprobe -version`.
2. Instale as bibliotecas: `python -m pip install numpy opencv-python`.
3. Se faltar o ffmpeg: `winget install Gyan.FFmpeg` no Windows, `brew install ffmpeg` no Mac.

No Mac use `python3` no lugar de `python`.

## Etapa 1

```
python scripts/decupa_of.py analisar "PASTA DOS BRUTOS" --seq-fps 23.976
```

Pergunte à pessoa o frame rate da timeline se ela não disse, porque o engasgo é medido nele.

| Opção | Para que serve |
| --- | --- |
| `--compressao 2.7` | Quanto bruto vira ouro. 2,7 serve para institucional e evento; 6 é bem mais seletivo |
| `--orc-ouro 5` | Minutos de ouro, no lugar da compressão |
| `--orc-duvida 6` | Minutos de dúvida |
| `--evento show` | Ajuste por tipo: `show`, `festa`, `casamento` ou `formatura` |
| `--saida PASTA` | Onde gravar. O padrão é `_decupa_of` dentro da pasta dos brutos |

A saída tem `DECUPA_OF.xml` (importar no Premiere ou DaVinci), `decupa_of.csv` (abrir em planilha) e `decupa_of.json`. No XML, V3 é ouro, V2 é dúvida e V1 é lixo. Os brutos nunca são alterados.

Para examinar um trecho só: `python scripts/decupa_of.py medir arquivo.mp4 3 8`.

### Como ler os alertas

| Alerta | Significado | O que fazer |
| --- | --- | --- |
| `aparado` | O tranco estava na ponta e o in/out foi encurtado | Nada |
| `ENGASGO` | O frame rate do bruto não casa com o da timeline | Seguir a velocidade sugerida no CSV ou trocar o trecho |
| `TRECHO-INSTAVEL(+1.2s)` | Tranco no meio do take, 1,2 s depois do in | Cortar antes ou depois |
| `atencao-tremor` | Tremor no limite | Conferir no olho |

Take com `TREMIDO` sai da seleção e aparece no lixo com esse motivo.

## Etapa 2 (opcional)

Só rode se a pessoa pedir. Avise antes que um mosaico de 12 quadros de cada take é enviado ao serviço de IA escolhido por ela.

A chave fica na variável de ambiente `OPENROUTER_API_KEY`. Nunca escreva a chave em arquivo nem na conversa.

```
python scripts/decupa_of.py ia "PASTA DOS BRUTOS/_decupa_of"
```

Recomende um modelo barato que aceite imagem. O padrão é `qwen/qwen3-vl-32b-instruct`, trocável com `--modelo`. Outra API compatível com a da OpenAI funciona com `--url` e a chave em `DECUPA_IA_CHAVE`. No nosso uso o custo ficou perto de US$ 0,0002 por take; o programa mostra o valor informado pela API no fim.

## A calibragem

Os números vêm das escolhas de um editor em material real e ficam no topo do script (`PRESET`, `MODELO` e `REGUA`). Não mude para adaptar a um frame rate ou resolução: o programa já converte tudo para a mesma régua.

- **Take:** um movimento contínuo. Só separa em pausa de 0,4 s, inversão real de sentido ou corte de câmera. Órbita não conta como inversão.
- **Nota:** 15 medidas do movimento. Sobe com movimento contínuo e aceleração suave; cai com tremor, trecho parado e take colado no começo ou no fim do arquivo.
- **Vetos:** desfoque no pior trecho, metade do take parado ou tremor acima da régua.
- **Solavanco:** 4,5 px por quadro numa entrega de 1920 px de altura a 23,976, ou 5,6% da altura do quadro por segundo.

## Limites

- A nota mede movimento, não conteúdo. Um take suave de uma parede pode virar ouro na etapa 1.
- Em 24p a seleção varia um pouco mais do que em 25p, 30p, 50p e 60p. Os trancos barrados são os mesmos; mudam takes de nota média ou baixa.
- Fumaça, strobe e cena muito escura atrapalham o rastreio. Nesses casos confira no olho.
