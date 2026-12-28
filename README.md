<p align="center"><img src="docs/img/capa.jpg" alt="DECUPA.VIDEO: decupagem por movimento e central de ferramentas para o Premiere" width="100%"></p>

<h1 align="center">DECUPA.VIDEO</h1>

<p align="center">
  <b>Decupa os brutos pelo movimento da câmera, sem gastar token, e junta as ferramentas de edição num painel só dentro do Premiere.</b>
</p>

<p align="center">
  <img alt="Beta aberta" src="https://img.shields.io/badge/beta-aberta-ff7a3c">
  <img alt="Windows testado" src="https://img.shields.io/badge/Windows-testado-2ea44f">
  <img alt="Mac precisa de testes" src="https://img.shields.io/badge/Mac-precisa%20de%20testes-d29922">
  <img alt="Licença GPL-3.0" src="https://img.shields.io/badge/licen%C3%A7a-GPL--3.0-1f6feb">
</p>

<p align="center">
  <a href="#instalar">Instalar</a> ·
  <a href="docs/como-funciona.md">Como a decupagem funciona</a> ·
  <a href="docs/painel.md">O painel, aba por aba</a> ·
  <a href="docs/custos.md">O que gasta token</a> ·
  <a href="docs/calibragem.md">Calibragem</a> ·
  <a href="CONTRIBUTING.md">Colaborar</a>
</p>

---

## O que é

Você chega do evento com 400 arquivos. Antes de editar, alguém precisa assistir a tudo, achar onde a câmera estava firme, marcar in e out e separar o que presta.

O DECUPA.VIDEO faz essa primeira peneira. Ele mede como a câmera se mexe em cada arquivo, encontra os movimentos contínuos, dá uma nota e entrega uma sequência do Premiere separada do melhor para o pior. Seus arquivos originais nunca são alterados.

São duas partes, e você pode usar só uma:

| | O que faz | Precisa do Premiere? |
| --- | --- | --- |
| **Skills para agentes de IA** | Você pede "decupa os brutos desta pasta" ao Claude Code (ou similar) e recebe um XML | Não. O XML também abre no DaVinci |
| **Painel do Premiere** | Navegador de takes com miniaturas, corte na batida, efeitos, transições, cor, narração e montagem | Sim |

## Veja em 1 minuto

<p align="center"><a href="https://poseidon13x-sys.github.io/decupa-video/#decupagem"><img src="docs/img/video-1.jpg" alt="Vídeo: como a decupagem funciona. Clique para assistir" width="100%"></a></p>

## Por que ele economiza token

Mandar vídeo para uma IA assistir é caro: o arquivo vira uma pilha de imagens, e você paga por cada uma. Aqui a ordem é outra.

```mermaid
flowchart LR
    A[Brutos do cartão] --> B[Etapa 1<br/>mede o movimento<br/><b>no seu computador</b>]
    B --> C[Só os melhores takes]
    C --> D[Sequência no Premiere]
    C -. opcional .-> E[Etapa 2<br/>IA de visão olha<br/><b>1 imagem por take</b>]
    E -.-> D
```

A etapa 1 é conta de movimento, a mesma ideia do estabilizador de imagem. Roda no seu computador, sem internet e sem custo. Se você quiser que uma IA confira o conteúdo, ela só olha os takes que passaram, com uma imagem de 12 quadros cada. A [tabela completa de custos](docs/custos.md) mostra item por item.

## Uma central em vez de dez abas abertas

Editar costuma ser um vai e volta: um site para o overlay da transição, outro para o efeito sonoro, o ElevenLabs para a narração, um gerador de vídeo para a passagem entre dois takes, uma pasta de proxies em algum lugar.

A ideia do painel é juntar isso onde você já está, com a timeline aberta.

<p align="center"><img src="docs/img/abas.png" alt="As três abas do painel: Produzir, Takes e Livre" width="100%"></p>

| Aba | Para que serve |
| --- | --- |
| **Produzir** | A fila que prepara tudo: importa, gera proxies e decupa enquanto você toma um café |
| **Takes** | O navegador do material: miniaturas, notas, filtros, busca e seleção para a timeline |
| **Livre** | 27 ferramentas de um clique para usar na sua edição: batida, efeitos, cor, transições, narração |

Cada uma está explicada em [O painel, aba por aba](docs/painel.md).

<p align="center"><a href="https://poseidon13x-sys.github.io/decupa-video/#painel"><img src="docs/img/video-2.jpg" alt="Vídeo: o painel, aba por aba. Clique para assistir" width="100%"></a></p>

## Instalar

Você não precisa saber programar. Quem instala é o seu agente de IA.

1. Clique em **Code > Download ZIP** no alto desta página e extraia num lugar definitivo do seu HD.
2. Abra o Claude Code (ou outro agente que mexa em arquivos) nessa pasta.
3. Peça:

> Leia o INSTALAR.md e instale o DECUPA.VIDEO para mim.

Ele confere o que já existe no computador, pede permissão antes de instalar qualquer coisa e testa no final. Quem preferir pode seguir o [INSTALAR.md](INSTALAR.md) à mão.

<p align="center"><a href="https://poseidon13x-sys.github.io/decupa-video/#instalar"><img src="docs/img/video-3.jpg" alt="Vídeo: instalar e usar. Clique para assistir" width="100%"></a></p>

## Skills para o seu agente

| Skill | Peça assim | Gasta token no serviço? |
| --- | --- | --- |
| [decupa-optical-flow](skills/decupa-optical-flow/SKILL.md) | "Decupa os brutos desta pasta, timeline em 23,976" | Não. A segunda etapa, com IA, é opcional |
| [batida-da-musica](skills/batida-da-musica/SKILL.md) | "Qual o BPM desta música e onde cai o drop?" | Não |
| [proxies-em-lote](skills/proxies-em-lote/SKILL.md) | "Gera proxy destes 40 arquivos" | Não |
| [painel-premiere](skills/painel-premiere/SKILL.md) | "Usa o burst no trecho que eu selecionei" | Depende da ferramenta |

A conversa com o próprio agente segue o plano que você já tem com ele. O que não gasta é o trabalho pesado de analisar o vídeo.

## Como está hoje

É uma **beta**. O que foi testado e o que não foi:

| | Situação |
| --- | --- |
| Decupagem por movimento | Testada em 24, 25, 30, 50, 60 e 120 qps, de 720p a 4K |
| Régua de solavanco | Funciona na skill. **Ainda não chegou ao painel** ([entenda](docs/como-funciona.md#skill-e-painel-não-são-iguais)) |
| Painel no Premiere 2026, Windows | Testado: Produzir, Takes, Livre, Transições e Grading |
| Painel no Mac | O código existe, mas falta alguém testar |
| Transições | Você traz os vídeos e sons. O projeto não inclui nenhum ([como montar](painel/transicoes/LEIA-ME.md)) |
| Fala, narração e transição por IA | Ainda não testadas nesta versão aberta. Narração e transição precisam da sua chave |
| Speed ramp | Precisa do plugin auxiliar. Ainda não testado nesta versão aberta |

## A história

O DECUPA.VIDEO nasceu dentro de uma rotina real de filmagem de eventos e ia virar um produto pago. Decidi abrir a beta: o código está todo aqui, sem conta, sem ativação e sem versão "pro" escondida.

É um projeto para ser construído pelas pessoas que usam. **Faça fork, mude, crie ferramentas novas e mande de volta se quiser.** Não precisa ser programador para ajudar: relatar um take mal julgado, testar no Mac ou sugerir uma ferramenta já conta muito. Comece pelo [guia de colaboração](CONTRIBUTING.md).

## Licença

[GPL-3.0](LICENSE). Você pode usar em trabalhos pagos, modificar e distribuir. Se distribuir uma versão modificada, ela também precisa ser aberta. Os vídeos que você edita são seus.

**Pedido do autor:** não use o código, os pesos da calibragem nem a mídia deste repositório para treinar modelos de IA. É um pedido de boa-fé e não altera os termos da licença.

Adobe e Premiere são marcas da Adobe. Este projeto não tem ligação com ela.
