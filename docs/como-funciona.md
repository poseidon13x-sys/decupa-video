# Como a decupagem funciona

[Voltar ao início](../README.md)

A decupagem tem duas etapas. A primeira resolve a maior parte do trabalho e não usa IA.

<p align="center"><a href="https://poseidon13x-sys.github.io/decupa-video/#decupagem"><img src="img/video-1.jpg" alt="Vídeo: como a decupagem funciona. Clique para assistir" width="100%"></a></p>

## Etapa 1: medir o movimento

### O que ele enxerga

Entre dois quadros, cada pedacinho da imagem anda um pouco. O programa mede para onde e quanto andou. O nome técnico é **optical flow**, e o princípio é o mesmo do estabilizador e da câmera lenta por interpolação.

<p align="center"><img src="img/fluxo.jpg" alt="À esquerda, setas abrindo do centro num avanço de câmera. À direita, setas caindo na câmera tremida" width="100%"></p>

Se todas as setas vão juntas para o mesmo lado, é uma pan ou um travelling. Se abrem a partir do centro, a câmera está avançando. Se mudam de direção o tempo todo, como na imagem da direita, é câmera na mão tremendo.

### O passo a passo

1. **Lê o arquivo** dez vezes por segundo de vídeo, numa versão pequena da imagem. Por isso é rápido, mesmo com 4K.
2. **Acha os takes.** Um take é um movimento contínuo. Ele só separa quando a câmera para, inverte o sentido de verdade ou há um corte. Uma órbita em volta da mesa é um take só.
3. **Dá uma nota.** Movimento contínuo, com aceleração suave, sobe a nota. Tremor, trecho parado e take colado no começo ou no fim do arquivo descem.
4. **Elimina o que não serve:** desfocado, curto demais ou parado na maior parte do tempo.
5. **Procura solavanco** nos takes escolhidos (só na skill, por enquanto). Se o tranco está na ponta, encurta o in ou o out e salva o take. Se está no meio, avisa em que segundo.
6. **Monta a sequência.**

### O que você recebe

<p align="center"><img src="img/evento-demo.jpg" alt="Resultado real da decupagem dos sete clipes do evento demo" width="100%"></p>

Um XML para importar no Premiere ou no DaVinci:

| Trilha | O que tem |
| --- | --- |
| **V3** | Ouro: comece por aqui |
| **V2** | Dúvida: vale uma olhada |
| **V1** | Lixo, com o motivo escrito no nome do clipe |

Nada é apagado. Se ele errou, o take está em V1, na mão. Também saem uma planilha (`decupa_of.csv`) e um arquivo com todas as medidas.

### Os avisos

| Aviso | Em português de set |
| --- | --- |
| `aparado` | O tranco estava na ponta. Já cortei |
| `TREMIDO` | Tremor de mão acima do limite. Foi para o lixo |
| `ENGASGO` | O frame rate do bruto não casa com o da timeline e a pan vai "pular" |
| `TRECHO-INSTAVEL(+1.2s)` | Tem um tranco 1,2 segundo depois do in |
| `atencao-tremor` | No limite. Confira no olho |

## Skill e painel não são iguais

Os dois usam a mesma medição de movimento e a mesma nota. As diferenças:

| | Skill | Painel |
| --- | --- | --- |
| Resultado | XML com ouro, dúvida e lixo | Sequência no projeto e miniaturas na aba Takes |
| Pilhas | Ouro, dúvida e lixo | Ouro, variações, dúvida e descartados |
| Régua de solavanco | Sim: apara ou manda para o lixo | **Ainda não.** Um take tremido pode aparecer como ouro, principalmente com pouco material |

No evento demo deste repositório, a skill mandou o clipe tremido para o lixo e o painel aproveitou dois trechos dele. Se o seu material tem muita câmera na mão, comece pela skill. Levar a régua para dentro do painel é uma ótima primeira contribuição.

## Etapa 2: uma IA olha o conteúdo (opcional)

A etapa 1 entende movimento, não assunto. Um travelling perfeito de uma parede vazia pode virar ouro.

Se você quiser, uma IA de visão confere só os takes escolhidos. Ela recebe **uma imagem por take**, com 12 quadros lado a lado, e aponta lixeira, fio no chão, gente da equipe no quadro e afins. Usa a sua chave, e essas imagens vão para o serviço que você escolher. Veja [quanto custa](custos.md).

## Quanto de ouro sair

Você manda na peneira. Na skill, é a **compressão**, quanto de bruto para cada minuto de ouro:

- `2.7` para institucional e evento, quando você quer bastante opção.
- `6` para aftermovie e pílula, quando só o mais forte interessa.

No painel, isso fica em **engrenagem > Tipo de vídeo que você vai montar**.

## Onde ele erra

- **Fumaça, strobe e cena muito escura** atrapalham o rastreio. Ele marca `CONFERIR`.
- **Conteúdo:** ele não sabe se a noiva fechou o olho.
- **Plano parado bonito** tende a cair, porque a nota premia movimento. Procure em V1 e V2.
- Em **24p** a escolha varia um pouco mais do que em 25, 30, 50 e 60.

A decupagem é uma assistente. Quem decide é você.

Próximo: [Como ele foi calibrado](calibragem.md) · [O painel, aba por aba](painel.md)
