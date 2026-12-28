# Sua biblioteca de transições

O projeto não traz vídeos nem sons. Você monta a biblioteca com os seus.

1. Ponha os vídeos de overlay em `lib/overlays` (`.mp4` ou `.mov`, fundo preto).
2. Ponha os sons em `lib/sfx` (`.wav` ou `.mp3`).
3. Com o Python que o [INSTALAR.md](../../INSTALAR.md) criou, rode nesta pasta: `python montar_catalogo.py`
4. Feche e abra o painel.

Ou peça ao seu agente: "monta a biblioteca de transições com os arquivos desta pasta".

É preciso ter pelo menos um vídeo e um som. Se quiser filtros no painel, separe os vídeos em subpastas, como `lib/overlays/luz` e `lib/overlays/glitch`.

Seus arquivos ficam só no seu computador: o Git ignora essa biblioteca. Use mídia que você tenha direito de usar.
