# Instalar o DECUPA.VIDEO

Este arquivo é para o seu agente de IA (Claude Code, Codex e similares). Abra o agente nesta pasta e peça:

> Leia o INSTALAR.md e instale o DECUPA.VIDEO para mim.

Quem preferir pode seguir os mesmos passos à mão.

## Regras para o agente

1. Descubra o sistema e siga só a coluna dele: Windows ou Mac.
2. Pergunte o que a pessoa quer: **só as skills** (parte A) ou **skills e painel do Premiere** (partes A e B). Fala e speed ramp são opcionais; ofereça só se ela for usar.
3. Antes de instalar um programa, fechar o Premiere ou trocar um painel que já existe, diga o que vai fazer e espere o sim.
4. Nunca peça, mostre ou grave na conversa uma chave de API. Nada aqui precisa de chave para funcionar.
5. Não é preciso administrador nem desligar antivírus. Se um passo falhar, leia o erro e a tabela do fim antes de tentar outra coisa.
6. No final, diga o que foi conferido e o que não foi.

`RAIZ` é a pasta deste arquivo, com caminho completo. Ela precisa estar num lugar definitivo: o painel roda a partir dela e para de funcionar se for movida. Se estiver em Downloads ou numa pasta temporária, mova antes de começar.

## A. Motor e skills

**1. Python 3.12 e ffmpeg.** Confira antes de instalar.

| | Windows (PowerShell) | Mac (Terminal) |
| --- | --- | --- |
| Conferir | `py -3.12 --version` e `ffmpeg -version` | `python3.12 --version` e `ffmpeg -version` |
| Python | `winget install Python.Python.3.12` | `brew install python@3.12` |
| ffmpeg | `winget install Gyan.FFmpeg` | `brew install ffmpeg` |

Depois de instalar, abra um terminal novo para o PATH valer. Se o Mac não tiver Homebrew, a pessoa instala por <https://brew.sh>, porque ele pede a senha dela.

**2. Ambiente Python próprio**, criado dentro de `RAIZ/painel`:

Windows:

```powershell
cd "RAIZ\painel"
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r brain\requirements.txt
```

Mac:

```bash
cd "RAIZ/painel"
python3.12 -m venv .venv
.venv/bin/python -m pip install -r brain/requirements.txt
```

**3. Skills.** Copie as pastas de dentro de `RAIZ/skills` para a pasta de skills do agente. No Claude Code é `~/.claude/skills/`. Copie sempre a `decupa-optical-flow`; as outras três são opcionais, e a `painel-premiere` só serve para quem instalar a parte B.

No fim de cada `SKILL.md` copiado, acrescente uma linha com o caminho completo: `DECUPA.VIDEO instalado em: RAIZ`. Rode os scripts com o Python do passo 2.

**4. Conferir.** Com esse mesmo Python, rode `RAIZ/testes/teste_invariancia.py`. Tem que terminar com `tudo certo`.

Se a pessoa só quer as skills, acabou aqui.

## B. Painel do Premiere

Precisa do Premiere Pro instalado. O painel foi testado no Premiere 2026 para Windows. **No Mac ele ainda não foi testado**: avise a pessoa e relate o que acontecer.

**1. Feche o Premiere**, com o projeto salvo pela própria pessoa.

**2. Copie o painel.** O destino, chamado de `DESTINO`, é:

- Windows: `%APPDATA%\Adobe\CEP\extensions\video.decupa.premiere`
- Mac: `~/Library/Application Support/Adobe/CEP/extensions/video.decupa.premiere`

Se `DESTINO` já existir, mova a pasta antiga para fora de `extensions`. Duas cópias ali dentro conflitam.

Windows:

```powershell
$destino = "$env:APPDATA\Adobe\CEP\extensions\video.decupa.premiere"
New-Item -ItemType Directory -Force (Split-Path $destino) | Out-Null
Copy-Item -Recurse "RAIZ\painel\extension-vibe" $destino
Copy-Item -Recurse "RAIZ\painel\jsx" "$destino\jsx"
```

Mac:

```bash
destino="$HOME/Library/Application Support/Adobe/CEP/extensions/video.decupa.premiere"
mkdir -p "$(dirname "$destino")"
cp -R "RAIZ/painel/extension-vibe" "$destino"
cp -R "RAIZ/painel/jsx" "$destino/jsx"
xattr -dr com.apple.quarantine "$destino" "RAIZ" 2>/dev/null
```

**3. Crie `DESTINO/config.json`** em UTF-8, com caminhos completos e barra normal (`/`) nos dois sistemas:

```json
{
  "projectRoot": "RAIZ/painel",
  "pythonPath": "RAIZ/painel/.venv/Scripts/python.exe",
  "ffmpegDir": "PASTA QUE TEM ffmpeg E ffprobe"
}
```

No Mac, `pythonPath` é `RAIZ/painel/.venv/bin/python`. Ache `ffmpegDir` com `(Get-Command ffmpeg).Source` no Windows ou `command -v ffmpeg` no Mac, e use a pasta, sem o nome do programa. O `ffprobe` tem que estar na mesma pasta.

**4. Permita painéis sem assinatura.** É a opção de desenvolvedor da Adobe, vale só para este usuário e libera qualquer painel não assinado. Explique isso à pessoa e anote o valor anterior, para poder desfazer.

Windows:

```powershell
9..12 | ForEach-Object {
  $k = "HKCU:\Software\Adobe\CSXS.$_"
  if (-not (Test-Path $k)) { New-Item $k -Force | Out-Null }
  Set-ItemProperty $k PlayerDebugMode "1"
}
```

Mac:

```bash
for v in 9 10 11 12; do defaults write com.adobe.CSXS.$v PlayerDebugMode 1; done
killall cfprefsd
```

**5. Conferir.** De dentro de `RAIZ/painel`, com o Python do ambiente:

- Windows: `.\.venv\Scripts\python.exe -m brain.doctor`
- Mac: `.venv/bin/python -m brain.doctor`

Linhas com `[x]` travam o uso: resolva cada uma. Linhas com `[!]` são avisos.

**6. Abrir.** No Premiere: **Janela > Extensões > DECUPA.VIDEO**. Com um projeto salvo, o topo do painel mostra o nome dele. Se aparecer, está instalado.

## Opcionais

### Speed ramp

Usa um plugin separado e pede o Premiere 26.2 ou mais novo. O arquivo `painel/helper-uxp/DECUPA.VIDEO-Helper.ccx` não tem assinatura da Adobe, então o Creative Cloud pode recusar.

1. Tente dar dois cliques no `.ccx`, com o Premiere fechado.
2. Se recusar, instale o **Adobe UXP Developer Tool** pelo Creative Cloud, clique em **Add Plugin**, escolha `painel/helper-uxp/fonte/manifest.json` e depois **Load**.
3. No Premiere, abra **Janela > Plugins UXP > DECUPA.VIDEO Helper** e deixe aberto.

### Transcrição de fala

Baixa vários GB. **Esta instalação ainda não foi testada**: avise a pessoa. Crie outro ambiente dentro de `RAIZ/painel`, com este nome exato:

- Windows: `py -3.12 -m venv .venv-narrativa` e depois `.\.venv-narrativa\Scripts\python.exe -m pip install -r brain\requirements-narrativa.txt`
- Mac: `python3.12 -m venv .venv-narrativa` e depois `.venv-narrativa/bin/python -m pip install -r brain/requirements-narrativa.txt`

### Biblioteca de transições

O projeto não traz vídeos nem sons. Se a pessoa tiver os dela, copie para `RAIZ/painel/transicoes/lib/overlays` e `lib/sfx` e, dentro de `RAIZ/painel`, rode:

- Windows: `.\.venv\Scripts\python.exe transicoes\montar_catalogo.py`
- Mac: `.venv/bin/python transicoes/montar_catalogo.py`

Pergunte se ela tem direito de usar esses arquivos. Feche e abra o painel no fim.

### Recursos de IA

A pessoa cola a própria chave no painel, em **Configurações (engrenagem) > Chaves de IA**. Ela fica só no computador dela, em `painel/.env`.

## Se der errado

| Sintoma | O que fazer |
| --- | --- |
| O painel não aparece em Extensões | Confira o passo B4, veja se existe `DESTINO/CSXS/manifest.xml` e reabra o Premiere |
| Abre, mas nada funciona | `projectRoot` aponta para uma pasta que não existe mais. Corrija o `config.json` e reabra o painel |
| Diz que não achou Python ou ffmpeg | Corrija `pythonPath` ou `ffmpegDir` no `config.json` |
| Mudou a letra do HD ou a pasta | Refaça o passo B3 com o caminho novo. Se moveu a pasta, recrie também o `.venv` |

## Atualizar

Baixe a versão nova por cima de `RAIZ`, repita o passo A2 sem recriar o ambiente e refaça B1 a B3.

## Desinstalar

Com o Premiere fechado, apague `DESTINO`, as pastas das skills e `RAIZ`. Se nenhum outro painel precisar, devolva `PlayerDebugMode` ao valor anotado. Os acervos ficam em `Documentos/DECUPA.VIDEO Acervos`; só apague se a pessoa pedir.
