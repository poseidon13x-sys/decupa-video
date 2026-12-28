# O que gasta token e o que não gasta

[Voltar ao início](../README.md)

Nada precisa de chave para começar. Sem chave, a parte de IA fica desligada e todo o resto funciona.

## Não gasta nada

Roda no seu computador:

- Decupagem por movimento, notas, solavanco e XML
- Proxies
- Leitura da batida, grade e corte na batida
- Navegador de takes: miniaturas, filtros, reclassificar, acervos
- Diretor montando pela **receita** (Festa eletrônica, Formatura, Emocional, Padrão do mercado)
- Burst, Take surpresa, Trocar, Tapa-buraco, Cobrir, Mini-diretor, Início · Meio · Fim
- Flash, Glow, Bounce, Glitch, Flicker, Dupla exposição, Speed ramp
- Correção de cor, Grading, Enquadrar
- Transições da biblioteca: 7 vídeos e 24 sons
- Tratar fala + música
- Transcrição de fala local, se você instalar o módulo opcional

## Gasta a sua chave

| Recurso | Serviço | O que é enviado |
| --- | --- | --- |
| Etapa 2 da decupagem | OpenRouter ou outro compatível | 1 imagem de 12 quadros por take escolhido |
| Etiquetas visuais na decupagem do painel | OpenRouter | Imagens dos takes. **Com a chave salva, isso liga sozinho** |
| Resumo do evento | OpenRouter | As etiquetas e textos do acervo |
| Pedido escrito ao Diretor | OpenRouter | O seu texto e a descrição dos takes |
| Montagem por fala | OpenRouter | O texto transcrito |
| Transição IA | OpenRouter, com chave separada | Os quadros dos dois lados do corte. O painel mostra o custo antes |
| Narração | ElevenLabs | O seu texto |
| Transcrição na nuvem | ElevenLabs | O áudio, só se você autorizar |

O painel soma os gastos em **engrenagem > Custos de IA**, por ferramenta e por período.

## A conta da economia

Uma hora de bruto, olhada um quadro por segundo, são **3.600 imagens** para a IA.

Pelo caminho daqui, essa hora passa primeiro pela medição local. Se sobrarem 60 takes, a etapa 2 manda **60 imagens**. E você pode pular essa etapa.

No nosso uso, a etapa 2 ficou perto de US$ 0,0002 por take com um modelo barato. Preço de modelo muda, então confira o do dia. O programa mostra o valor informado pelo serviço no final.

## E a conversa com o agente?

Pedir "decupa esta pasta" ao Claude Code usa um pouco do seu plano com ele, pela conversa. O vídeo não entra nessa conversa: o agente só roda o programa e lê o resultado.

## Suas chaves

Ficam no arquivo `painel/.env` do seu computador e não vão para o GitHub. Coloque limite de gasto na sua conta do serviço, por garantia.

Próximo: [Configurar o painel](configurar.md)
