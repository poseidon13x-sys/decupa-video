---
name: painel-premiere
description: Opera o painel DECUPA.VIDEO aberto no Premiere - troca de aba, lê a tela, clica em botões e tira foto do painel. Use quando pedirem para usar uma ferramenta do DECUPA.VIDEO na timeline aberta, conferir o que o painel mostra ou diagnosticar um erro nele.
---

# Operar o painel no Premiere (DECUPA.VIDEO)

O Premiere precisa estar aberto, com um projeto salvo e o painel visível em **Janela > Extensões > DECUPA.VIDEO**.

```
python scripts/painel.py ler
python scripts/painel.py ir takes
python scripts/painel.py botoes
python scripts/painel.py clicar "Trazer acervo"
python scripts/painel.py ferramenta burst
python scripts/painel.py foto painel.png
```

- `ir` aceita `produzir`, `takes` e `livre`.
- `clicar` procura o texto do botão e recusa quando acha mais de um.
- `ferramenta` clica num cartão da aba Livre pelo nome interno. `ler` na aba Livre mostra quais existem.
- Depois de cada clique, rode `ler` para ver o resultado e a mensagem do painel.

## Regras

1. Ferramentas da aba Livre mexem na timeline aberta. Diga o que vai fazer e espere o sim. Sugira trabalhar numa cópia da sequência.
2. Quem seleciona os clipes na timeline é a pessoa. Peça isso antes de rodar a ferramenta.
3. Transição IA, Narração, Resumo do evento e pedidos escritos ao Diretor podem gastar a chave da pessoa. Avise antes.
4. Não leia nem mostre o conteúdo do arquivo `.env`.

A conexão é local, pela porta 8088, e só existe com o painel aberto.
