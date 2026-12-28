# Colaborar

Este projeto é para ser construído por quem edita. Você não precisa programar para ajudar.

## Sem programar

- **Testar no Mac.** É o que mais falta. Siga o [INSTALAR.md](INSTALAR.md) e conte até onde foi.
- **Mostrar um erro de julgamento.** Um take bom que foi para o lixo, ou o contrário. Diga o motivo que apareceu e descreva o movimento da câmera.
- **Contar do seu tipo de trabalho.** A calibragem nasceu em eventos. Esporte, clipe, documentário e publicidade pedem réguas diferentes.
- **Sugerir uma ferramenta.** Que aba do navegador você abre toda vez que edita? Talvez ela caiba no painel.

Abra uma [issue](../../issues/new/choose) e escolha o modelo. **Não envie material de cliente**, rostos sem autorização nem chaves de API.

## Mudar com ajuda de um agente de IA

1. Clique em **Fork**, no alto da página, e baixe a sua cópia.
2. Abra o agente na pasta e explique o que quer mudar, como explicaria a um colega.
3. Peça para ele rodar os testes.
4. Teste você mesmo numa **cópia** de um projeto do Premiere.
5. Abra um **pull request** contando o que mudou e como testou.

Forks com outro rumo também são bem-vindos, desde que mantenham a licença.

## Por onde começar

| O que falta | Tamanho |
| --- | --- |
| Testar a instalação e o painel no Mac | Não precisa programar |
| Levar a régua de solavanco da skill para o painel | Médio |
| Calibrar a nota para outros tipos de vídeo | Médio, com material seu |
| Um pacote inicial de overlays e sons com licença livre | Pequeno |
| Cravar os cortes do Diretor na batida, como opção | Pequeno |

## Onde fica cada coisa

| Pasta | O que tem |
| --- | --- |
| `skills/` | As skills para agentes |
| `painel/extension-vibe/` | O painel: telas e botões |
| `painel/jsx/` | O que mexe na timeline do Premiere |
| `painel/brain/` | O motor em Python: decupagem, batida, montagem |
| `painel/transicoes/` | Montador da biblioteca de transições de cada pessoa |
| `painel/helper-uxp/` | Plugin auxiliar do speed ramp |
| `testes/` | Prova de que a medida não muda com frame rate e resolução |

O nome `vibe` aparece no código porque era o apelido antigo do projeto.

## Testes

```
cd painel/extension-vibe && node --test
cd painel && python -m pytest brain
python testes/teste_invariancia.py
```

Os do Python precisam de `pip install -r painel/brain/requirements-dev.txt`. Alguns poucos já falhavam antes da abertura: compare com o resultado antes da sua mudança.

## Combinados

- Nada de conta, ativação ou coleta de dados.
- Recurso que gasta dinheiro avisa antes e fica desligado sem chave.
- Os originais da pessoa nunca são alterados.
- Mídia nova só com direito de distribuir.
- Texto da interface em português simples, para quem edita.
