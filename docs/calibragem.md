# Como ele foi calibrado

[Voltar ao início](../README.md)

## De onde vêm os números

Um editor de eventos separou takes que usaria e takes que descartaria, em material real de trabalho. O programa mediu **15 características do movimento** em cada um e aprendeu quais pesam na escolha.

O resultado é uma fórmula pequena, que cabe em poucas linhas e está aberta no topo do [script](../skills/decupa-optical-flow/scripts/decupa_of.py). Não é uma rede neural e não aprende com os seus vídeos.

O que mais pesa:

| Pesa a favor | Pesa contra |
| --- | --- |
| Quantidade de movimento no quadro | Movimento que é do assunto, e não da câmera |
| Aceleração suave: entra e sai macio | Tremor que sobra depois de descontar o movimento |
| Direção constante | Take colado no começo ou no fim do arquivo |
| | Trecho parado |

## Quanto ele acerta

No teste com takes que a fórmula não tinha visto, o índice AUC foi **0,83**. Na prática: mostre a ele um take que o editor guardaria e um que descartaria, e em cerca de 83 de cada 100 pares ele dá nota maior para o certo. Jogar moeda daria 50.

É bom para uma primeira peneira e não substitui o seu olho. E é o gosto de **um** editor de **eventos**. Se você filma esporte, clipe ou documentário, a régua pode não ser a sua. Esse é um dos pontos em que [a colaboração mais ajuda](../CONTRIBUTING.md).

## Mesmo resultado em qualquer câmera

Um pan gravado em 60 quadros anda metade por quadro do que o mesmo pan em 30. Sem correção, a nota mudaria com a câmera. Por isso tudo é medido em **tempo real e em porcentagem do quadro**, nunca em pixels por quadro.

O repositório traz a prova: o teste gera o mesmo movimento em 8 combinações de frame rate e resolução e confere se a medida bate.

```
python testes/teste_invariancia.py
```

Em brutos reais, a diferença média de nota ficou em até 0,02 para 30 e 60 qps e para a troca de resolução. Em 24, 25 e 50 qps ficou entre 0,11 e 0,28, o que troca alguns takes de nota média.

## A régua do solavanco

| | Limite |
| --- | --- |
| Tremor de mão | 4,5 pixels por quadro, numa entrega com 1920 px de altura a 23,976 |
| O mesmo em qualquer formato | 5,6% da altura do quadro por segundo |

Essa régua hoje roda na skill, e ainda não no painel. Acima do limite o take é `TREMIDO`. O limite saiu da comparação com montagens prontas: até onde um tremor passava sem incomodar.

## Como foi feito

1. **Optical flow:** bruto de evento quase não tem corte, então separar por cena não basta. O take virou um movimento contínuo.
2. **Nota calibrada:** as escolhas do editor viraram a fórmula acima.
3. **Régua do solavanco:** takes de nota boa ainda tinham trancos curtos. Entrou a segunda medição, quadro a quadro, só nos escolhidos.
4. **Qualquer frame rate e resolução:** a medida deixou de depender da câmera.
5. **Versão aberta:** saíram ativação, material de clientes e serviços obrigatórios.

O código foi escrito com agentes de IA, com as decisões e os testes conduzidos por quem edita.

## Mudar a régua

Na skill, use `--compressao` e `--evento show`, `festa`, `casamento` ou `formatura`. No painel, reclassificar um take na aba Takes corrige aquele acervo.

Mexer nos números do topo do script muda a nota de tudo. Se for testar, faça num fork e conte o que descobriu.

Próximo: [O que gasta token](custos.md)
