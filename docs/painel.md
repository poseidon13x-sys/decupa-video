# O painel, aba por aba

[Voltar ao início](../README.md) · [Configurar](configurar.md)

Abra em **Janela > Extensões > DECUPA.VIDEO**, com o projeto salvo. O alto do painel mostra o projeto e a sequência ativa: é nela que as ferramentas trabalham.

<p align="center"><a href="https://poseidon13x-sys.github.io/decupa-video/#painel"><img src="img/video-2.jpg" alt="Vídeo: o painel, aba por aba. Clique para assistir" width="100%"></a></p>

## Produzir: a fila que prepara o material

<p align="center"><img src="img/aba-produzir.png" alt="Aba Produzir com a fila automatizada" width="60%"></p>

Marque o que quer e aperte **Disparar a fila**. O que já está pronto ela pula.

1. **Importar vídeos:** do cartão (com cópia conferida), de uma pasta, de uma bin que já existe, de um acervo antigo ou da seleção na timeline.
2. **Proxy:** gera versões leves e já anexa no Premiere.
3. **Decupar movimento:** separa em ouro, variações, dúvida e descartados e cria a sequência `DECUPADO`.
4. **Decupar fala:** transcreve cada arquivo. É opcional e precisa do módulo de fala.
5. **Resumo do evento:** um texto do que aconteceu. Usa IA.
6. **Gerar ideia:** deixa uma primeira montagem pronta.

Pode fechar o painel: a fila continua, e o que ficou pronto entra no projeto quando você voltar.

## Takes: o navegador do material

<p align="center"><img src="img/aba-takes.png" alt="Aba Takes com as miniaturas do evento demo" width="60%"></p>

Cada miniatura é um take, com pilha e duração.

- **Passe o mouse** para percorrer o take.
- **Um clique** toca. **Dois cliques** levam para a timeline.
- **Reclassifique** quando discordar: ouro, variação, dúvida ou descartado.
- **Filtre** por pilha, uso, origem e cena. **Busque** pelo conteúdo, se houver etiquetas.
- **Trazer acervo** abre uma decupagem guardada de outro projeto.
- **Usar como pool** transforma o resultado do filtro na fonte das ferramentas da aba Livre.

> **Pool** é o conjunto de takes de onde as ferramentas tiram material. Escolha bem a pool e tudo o que vem depois melhora.

## Livre: 27 ferramentas na sua timeline

<p align="center"><img src="img/aba-livre.png" alt="Aba Livre com os cartões das ferramentas" width="60%"></p>

**Um clique** roda com o último ajuste. O **lápis** abre as opções. A **estrela** fixa no rodapé.

### Material

| Ferramenta | O que faz |
| --- | --- |
| Decupar só a seleção | Decupa os clipes selecionados ali mesmo |
| Decupar fala | Transcreve a seleção e cria um acervo de falas |
| Diretor IA | Monta uma ideia inteira na batida da música, numa cópia da sequência |
| Resumo do acervo | O que aconteceu, em texto |

### Montar e ritmo

| Ferramenta | O que faz |
| --- | --- |
| Burst | Rajada de cortes rápidos |
| Take surpresa | Solta um take no cursor. Clicou de novo, vem outro |
| Corte na batida | Passa a lâmina na batida mais próxima |
| Mini-diretor | Monta alguns compassos a partir do cursor |

### Corrigir e refinar

| Ferramenta | O que faz |
| --- | --- |
| Correção de cor | Equilibra os takes selecionados no Lumetri |
| Tapa-buraco | Preenche vãos com takes ainda não usados |
| Trocar | Põe outro take no lugar, com a mesma duração |
| Início · Meio · Fim | Desliza o trecho usado dentro do take |
| Enquadrar | Altura, mosaico e inversão |
| Colar cortes na batida | Rola os cortes até a batida, sem abrir buraco |
| Cobrir B-roll | Cobre a fala com um take |

### Acabamento

| Ferramenta | O que faz |
| --- | --- |
| Grading | Camada de look por cima de tudo: LUT, bloom e halation |
| Speed ramp | Acelera a entrada ou a saída. Precisa do plugin auxiliar |
| Flash, Glow, Bounce, Glitch, Flicker | Efeitos curtos, feitos com recursos do próprio Premiere |
| Dupla exposição | Outro take por cima, no modo clarear |
| Transições | Overlay e som juntos, centrados no corte. Você traz os arquivos |
| Transição IA | Gera um vídeo que liga dois takes. Usa a sua chave |
| Narração | Escreve, gera a voz e coloca no cursor. Usa a sua chave |
| Tratar fala + música | Limpa a voz e abaixa a música quando alguém fala |

### Transições

O projeto não traz vídeos nem sons de transição. Ponha os seus na pasta `painel/transicoes`, rode o montador uma vez e a biblioteca aparece no painel, com miniaturas e filtros. O [guia da pasta](../painel/transicoes/LEIA-ME.md) mostra os quatro passos, ou peça ao seu agente: "monta a biblioteca de transições com os arquivos desta pasta".

Com a biblioteca pronta, selecione os clipes dos dois lados do corte, abra o lápis de **Transições**, escolha o vídeo e o som e aplique. O próximo clique no cartão repete o mesmo par.

## O Diretor

1. Na aba Livre, abra **Diretor IA** e escolha a música. Ele lê o BPM, a primeira batida e o drop.
2. Confira de ouvido. Se o BPM saiu pela metade ou em dobro, troque com um clique.
3. Escolha a receita e a ousadia.
4. Veja a prévia e aperte **montar**.

<p align="center"><img src="img/diretor.png" alt="Prévia do Diretor com os cortes previstos sobre a música e as miniaturas" width="60%"></p>

A montagem nasce numa cópia (`IDEIA A`, `IDEIA B`), e a sua sequência fica como estava. Os cortes seguem o ritmo medido de edições reais e nem sempre caem cravados na batida. Para cravar, use **Colar cortes na batida**.

## Desfazer

O `Ctrl+Z` do Premiere desfaz quase tudo. Quando não desfaz, o painel avisa e mostra um botão **Desfazer**.
