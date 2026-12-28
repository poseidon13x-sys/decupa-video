# CONTRATO de interfaces — suite Editar (VIBE v3)

Fonte de verdade pros workstreams paralelos. NÃO mudar formatos sem atualizar aqui.

## Memória única: `<pasta de trabalho>\vibe_projeto.json`

```json
{
 "versao": 1,
 "projeto": "C:/caminho/do/projeto.prproj",
 "camadas": [{
   "id": "c1", "bpm": 124, "primeiraBatida": 4.025, "passo": 1,
   "duracaoModo": "proxima|musica|digitada", "duracaoValor": 0,
   "corIdx": 0, "fonteAudio": "F:/.../musica.wav", "clipeMusicaNodeId": "",
   "musica": {"dur_s": 215.0, "drop_s": 7.75,
              "secoes": {"pre_drop": [0, 7.75], "drop": [7.75, 180.2], "fade": [180.2, 215.0]},
              "fills": [{"compasso": 12, "t": 23.2, "intensidade": 1.8}],
              "fase_s": 0.12, "offset_timeline": 3.0}
 }],
 "decupagens": {"movimento": "path/DECUPADO_OURO_manifest.json",
                "fala": "path/DECUPADO_FALA_manifest.json"},
 "styleDNA": {"ajustes": {"intensidade": 0}},
 "config": {"horizonteMin": 30, "avisos": true, "tetoMarkers": 4000,
            "padraoPasso": 1, "padraoDuracao": "proxima",
            "ducking": {"reducao_db": -12, "rampa_s": 2.5}}
}
```
- Painel lê no boot (pasta = `<dir do .prproj>\_decupar` ou personalizada) e grava a cada mudança.
- Pipelines de decupagem fazem merge do próprio campo em `decupagens` ao terminar (criam o arquivo se faltar).

### Coordenadas: ARQUIVO da música × TIMELINE (regra fixa — decisão de 02/jul, D2)
- `musica.secoes/fills/drop_s` estão SEMPRE em tempo do **ARQUIVO** de áudio (o `pre_drop`
  começa em 0). O `analisar_trilha` só conhece o arquivo — nunca a timeline.
- `primeiraBatida` é em tempo da **TIMELINE** (`startSeq − inPoint + fase_s`).
- Dois campos novos gravados na criação da camada **pela música** (ausentes quando ela
  nasceu só por playhead+BPM):
  - `musica.fase_s` — 1º beat dentro do ARQUIVO (vem do `analisar_trilha`).
  - `musica.offset_timeline` — `startSeq − inPoint` do clipe da música na timeline
    (ou seja, onde o instante 0 do arquivo cai na timeline). Mantido em sincronia ao
    re-ancorar/assentar a música (soma o delta do movimento).
    Conversão arquivo→timeline: `t_timeline = t_arquivo + offset_timeline`. Ex.: o burst
    "só nos fills" converte cada fill por `f.t + offset_timeline`; sem esse campo, avisa
    (língua leiga) e cai no corte por batida, sem o filtro.
- **RASCUNHO do Diretor (sequência NOVA)**: trabalha 100% em coords de ARQUIVO. A música
  entra com start 0 / in 0; a grade de beats do bloco é ancorada em `drop_s`
  (`offset = drop_s % beat`, estendendo pra trás no pre_drop); o 1º clipe de vídeo vai de 0
  ao 1º beat > 0 dessa grade e daí em diante todo corte cai na grade. Duração-alvo do bloco
  em coords de arquivo (`dur_s`, respeitando `duracaoModo`).

### TRILHA VIRTUAL — `vibe_projeto.json.trilha` (02/08/2026)

A trilha da edição pode ser N músicas cortadas/reordenadas na mão. Em vez de exigir
um arquivo de música (ou export da mixagem), o painel LÊ os clipes de áudio da
sequência e o `trilha_timeline.py` compõe a curva da obra. A memória guarda só o
ponteiro — a curva é grande e vive no arquivo:

```json
"trilha": {"path": "<pasta de trabalho>/trilha_obra.json", "sequenceId": "...",
           "assinatura": "sha1 dos pedaços", "marcaHost": "<impressão leve, JS>",
           "lidoEm": 1754170000000, "resumo": {"musicas": [...], "drops": [...], ...}}
```

`trilha_obra.json` (v1) — **coords de TIMELINE** (o campo `coords` é parte do
contrato; `musica.*` continua em coords de ARQUIVO, decisão D2):

```json
{"versao": 1, "fonte": "timeline", "coords": "timeline", "dur_s": 214.5,
 "sequenceId": "...", "assinatura": "...",
 "musicas": [{"path": "G:/…/drop.mp3", "nome": "drop.mp3", "dur_arquivo_s": 215.0,
              "bpm_sugerido": 124,
              "trechos": [{"inicio": 0.0, "fim": 32.4, "fonte_in": 10.0, "fonte_out": 42.4}]}],
 "drop_s": 12.4, "drops": [12.4, 88.0],
 "secoes": {"pre_drop": [0, 12.4], "drop": [12.4, 190.0], "fade": [190.0, 214.5]},
 "fills": [{"t": 44.2, "intensidade": 1.8}],
 "silencios": [[32.0, 33.5]],
 "energia": {"passo_s": 0.05, "v": [0.0, …]}, "avisos": ["…"]}
```

- Identidade de música = **arquivo** (decisão do editor): pedaços do mesmo arquivo
  são UMA música reestruturada, e a estrutura é re-derivada na ordem em que soa.
- `fills` sai sem `compasso` (trilha emendada não tem compasso confiável); o
  consumidor (`montador.fill_ativo`) só lê `t`/`intensidade`.
- O `diretor.py` injeta o bloco lido em cada camada como `camada["trilha"]`.
  Arquivo ausente/estragado = `AVISO` e montagem sem trilha — nunca erro.
- Consumo: `planejar_slots_cortes` anota `secao` (pelo tempo ABSOLUTO), `energia`
  (média do vão, 0–1) e `acento`; `_escolher_unico` casa `energia` do vão com
  `montador.energia_do_take` (mov.mag_media / mov_tags). Durações dos vãos de
  markers **não** mudam — onde cortar é do editor.

## `timeline.json` (dump da sequência ativa, gerado pelo jsx `editarDumpTimeline()`)

```json
{"seq": {"nome": "x", "fps": 29.97, "w": 5888, "h": 3312, "in_s": 0, "out_s": 0, "playhead_s": 12.3},
 "video": [{"track": 0, "nodeId": "", "nome": "", "path": "F:/...MOV",
            "start": 10.0, "end": 14.5, "inPoint": 3.2, "selecionado": true, "desabilitado": false}],
 "audio": [{"track": 0, "nodeId": "", "nome": "", "path": "...",
            "start": 0, "end": 215, "inPoint": 0, "selecionado": false}]}
```

## `RASCUNHO_<letra>_clips.json` — contrato frame-exato do Diretor

O objeto raiz declara `fps`, a cadência em que o plano foi calculado. Cada clipe
conserva os campos legíveis em segundos (`in`, `out`, `start`, `end`,
`dur_timeline_s`) e leva também `_start_f` e `_dur_f`, inteiros nessa taxa.
Em cada trilha contínua, o boundary é compartilhado por construção:
`_start_f[i] + _dur_f[i] == _start_f[i+1]`. Os segundos representam o boundary
exato (`frame/fps`), nunca o meio do frame.

O host `criarAplicarClips` usa `_start_f` com `Sequence.timebase` e chama
`Track.overwriteClip(projectItem, ticksString)`. Gate da API consultado em 18/jul/2026:
a documentação do Premiere define o parâmetro `time` de `Track.overwriteClip` como
**String em ticks**, e `Sequence.timebase` como **ticks por frame**. O fallback também
usa `Time.ticks`; este fluxo não depende do arredondamento seconds→frame do Premiere.
O painel entrega ao Diretor o fps medido na sequência-alvo. Como defesa para
rascunhos antigos, se `fps` do plano divergir do fps real, o host converte cada
boundary compartilhado para a cadência-alvo antes do plantio; nunca converte
durações isoladas, portanto não introduz gaps cumulativos.
JSON antigo sem os campos de frame continua aceito por fallback de compatibilidade.

## CLIs Python (py -3.12 salvo indicação; stdout: `PROGRESS k/n etapa`, `AVISO ...`, no fim `RESUMO {json}` e/ou linhas `XML <path>` / última linha JSON)

1. `analisar_trilha.py <audio> [--bpm-travado N] [--completa]`
   → última linha JSON `{bpm_bruto, sugestao, oitavas, fase_s, pico_onset_s, dur_s}` e,
   com `--completa`, + `{drop_s, secoes, fills}` (formato da memória acima).
1b. `trilha_timeline.py <trilha_host.json> <pasta_saida> [--cortes t1,t2,…] [--tol-sugestao 0.25]`
   → grava `trilha_obra.json` (formato acima), linha `TRILHA <path>` e, na última
   linha, o RESUMO (sem a curva): `{path, dur_s, assinatura, musicas[], trechos,
   drops, fills, silencios, sugestoes[{t,motivo,forca}], avisos}`.
   Entrada = saída do jsx `editarLerTrilhaTimeline()`. Cache por arquivo em
   `<pasta_saida>/cache/<sha1(caminho|tamanho|mtime)>.json` (curvas a 20 Hz).
   `--cortes` = markers do editor: só sugere o que ainda NÃO está marcado.
2. `diretor.py <vibe_projeto.json> <pasta_saida> --modo batida|institucional
    --fonte memoria|selecao [--timeline timeline.json] --multibpm regiao|musica:<idCamada>
    --opcoes 1|3 [--estilo calmo|padrao|intenso] [--generativo 0|1]`
   → gera `RASCUNHO_A.xml` (e `_B/_C` se `--opcoes 3`, cada uma com rótulo do que variou
   no RESUMO); 1 linha `XML <path>` por arquivo. XMEML formato-mãe, originais linkados,
   trilha de música incluída SEM efeitos. `--multibpm regiao` com N camadas = N BLOCOS
   concatenados (bloco k = música da camada k, in 0, com a SUA grade ancorada no drop;
   fronteira = respiro de 1 compasso do bloco seguinte); a trilha recebe as N músicas EM
   SEQUÊNCIA; o RESUMO informa os `blocos`. Generativo: `deepseek/deepseek-v4-flash`
   (OpenRouter; key `OPENROUTER_API_KEY` no `.env` da raiz — NUNCA imprimir/commitar)
   PLANEJA (ordem temática/arco/lettering/ritmo em JSON); motor determinístico executa.
   Com plano, grava também `plano_<letra>.json` = lettering resolvido nos tempos do
   RASCUNHO no formato `[{"t": s, "texto": "..."}]` (linha `PLANO <path>`).
3. `texto.py <vibe_projeto.json> <pasta> --tarefa roteiro|tts
    [--plano plano.json]`
   → `textos.json`: `[{"t": 12.3, "dur": 4.0, "texto": "...", "tipo": "roteiro"}]`;
   `--tarefa tts` gera WAVs (ElevenLabs, só se `ELEVENLABS_API_KEY` no .env; senão AVISO).
   `--plano` aceita blocos `roteiro`/`narracao` do plano do diretor (dict tolerante).
4. `autofill.py <vibe_projeto.json> <timeline.json> [--regiao in,out]`
   → `insercoes.json`: `[{"t": 33.1, "orig": "F:/...MOV", "in": 5.2, "out": 8.1, "nome": "..."}]`
   (melhor take NÃO usado de grupo/tema compatível com vizinhos, cortado na grade local,
   anti-repetição).
5. `audio_acabamento.py <vibe_projeto.json> <timeline.json> --funcao ducking|nivelar|aparar`
   → ducking: `{"alvoNodeId": "...", "keyframes": [{"t": 10.0, "db": 0}, ...]}` com a ASSINATURA:
   poucos keyframes lineares/longos; falas com vão <2s unidas num platô; descida começa
   2-3s ANTES da fala e termina ~0,3s DEPOIS do início dela (come um tiquinho); subida suave.
   nivelar: `{"ganhos": [{"nodeId": "...", "db": 2.5}]}` (RMS por ffmpeg no trecho usado).
   aparar: `{"cortes": [{"nodeId": "...", "t_ini": 1.2, "t_fim": 2.0}]}` (vãos a desabilitar).
   Fala vem da memória (manifest fala) OU Silero no `.venv-narrativa` (fallback).

## jsx/editar.jsx — funções (ES3, retornam "OK ..."/"ERRO ...", JSON via _json())

Existentes: `editarTrilhaSelecionada` · `editarPlayhead` · `editarLimparGrid` · `_moverClip`.
Novas/alteradas:
- `editarGerarGrid(bpm, inicio, fim, passo, nome, corIdx)` — markers de `inicio` a `fim`,
  nome `gridN`, cor por índice; `_limparGrid(nome)` seletivo.
- `editarSnap(camadasJson, magnetico)` — snap por região (camada dona do início do clipe).
- `editarMoverAudioSelecionado(delta)` — move itens de áudio selecionados.
- `editarDumpTimeline()` — o timeline.json acima.
- `editarInserirClipes(json)` — insere `[{t, path, in, out, trackHint}]` em track ACIMA
  (QE `addVideoTrack`; fallback: pedir track vazia). Usado por Burst e Autofill.
- `editarAplicarKeyframesVolume(json)` — keyframes no componente Volume/Level do clipe
  (conversão dB→valor do Level; spike documentado no código).
- `editarAplicarGanho(json)` / `editarDesabilitarTrechos(json)` (razor QE + disable) /
  `editarAplicarEQ(json)` (QE addAudioEffect; spike, best-effort).
- `editarLerMarkers(nomeGridExcluir)` — tempos dos markers do EDITOR (os `grid*` do
  painel ficam de fora) → `"OK <n>|t1,t2,…"`. É a grade de procedência "markers".
- `editarLerTrilhaTimeline()` — clipes de áudio da sequência (path, posição, janela,
  desabilitado, faixa muda) → entrada do `trilha_timeline.py`. O host RELATA tudo;
  quem julga o que é música é o brain.
- `editarPlantarMarkers(temposCsv, nome, corIdx)` — marcadores SUGERIDOS pela
  leitura da trilha. Nome `grid*` é recusado; reconstrói só os do mesmo nome;
  marcador do editor nunca é tocado. Remoção: `editarLimparGridLote(nome, max)`.

## Regras pra TODOS os agentes
- Comentários/UI em pt-BR; nomes ASCII; JSON em utf-8.
- NÃO commitar (o orquestrador commita). NÃO tocar arquivos fora da própria lista.
- NÃO instalar pacotes (numpy/cv2 no py -3.12; torch/silero no .venv-narrativa; ffmpeg/ffprobe no PATH).
- Chave OpenRouter/ElevenLabs: só ler do .env; nunca imprimir/commitar.
- Nada é apagado/sobrescrito na timeline do usuário — só adicionar/desabilitar.
- UI: poucos botões stateful, autoexplicativos, língua de gente (regra do editor).
- Testar o que der sem Premiere (pytest/node); spikes de API do Premiere = implementar
  com fallback + marcar `// SPIKE:` e listar no relatório final.

## EXTENSOES v4 — metadados por take pro navegador (aba TAKES). SO ADITIVO.

Fase A do redesign VIBE EDITING v4. Nada dos campos antigos muda; tudo abaixo e'
acrescimo. Gerado por `decupar_pipeline.py` (producao) e `decupar_ouro.py` (CLI),
mantidos em sincronia. Helpers em `brain/take_meta.py` e `brain/visao/tag_take.py`.

### Manifest de movimento (`DECUPADO_OURO_manifest.json`) — campos NOVOS

Novo campo top-level:
- `proxies`: `{id_base: caminho_proxy | null}` — cruzamento src->proxy, mesmo indice-base
  de `originais` (basename do original sem extensao). `{}` no CLI (sem proxy).

Cada item de `takes[]` (alem de src/in/out/score/pilha/grupo/local/sujeito) ganha:
- `mov`: bloco com TODAS as features de `of/metricas_take.caracterizar_take`
  (dur, direcionalidade, reversoes_ps, tremor_residual, suavidade_acel, mag_media,
   fracao_estatica, div_media, regvar_media, blur_medio, borda_ini, borda_fim,
   pos_centro), arredondadas a 4 casas; `null` se o trecho nao tiver amostras.
- `mov_tags`: subconjunto de `["estatico","suave","intenso","orbita"]` (limiares em
  `take_meta`: estatico fracao_estatica>=0.50; suave suavidade_acel>=0.30 E
  tremor_residual<=0.35 E nao-estatico; intenso mag_media>=8.0; orbita
  motion_type=="orbital" OU regvar_media>=0.85).
- `motion_type` / `motion_conf`: herdados do coalescer por maior sobreposicao
  (`null` quando o `fronteiras.json` nao tem o campo `coalescer_mov`).
- `framing` (close|medio|aberto|detalhe), `balde` (hero|cobertura),
  `movimento_motivado` (bool), `peak_frac` (0-1), `tema` (enum EXATO:
  pessoas|comida_bebida|ambiente_decoracao|objeto_detalhe|natureza_paisagem|
  arquitetura_urbano|palco_apresentacao|veiculos), `gente` (0|1|grupo) — da visao
  EXPANDIDA (1 chamada por take, prompt combinado; `null`/ausente sem chave).
- `proxy`: caminho do proxy da fonte (ou `null`).
- `sprite`: caminho RELATIVO do tile 4x3 do take (`sprites/takes/<src>_<in:.1f>.jpg`),
  asset PERMANENTE pro hover-scrub do navegador; `null` no CLI.

`lixo[]` deixa de ser `{src,in,out}` e vira OBJETO — mantendo `src`/`in`/`out`
(compat com quem lia lixo) + `motivo` (static|blur|curto|orcamento|sem-dados,
logica de `verdict.py` adaptada a selecao-first) + os mesmos campos `mov`,
`mov_tags`, `motion_type`, `motion_conf`, `proxy`, `sprite` e de visao dos takes.

### `analise/fronteiras.json` — campo NOVO `coalescer_mov`
Por fonte, alem de `coalescer` (`[[in,out]]`, intacto): `coalescer_mov` =
`[{in,out,motion_type,confidence}]` (rotulos do coalescer, pra herdar no manifest).
Caches antigos sem o campo -> motion_type `null`.

### `estimativa` (linha `ESTIMATIVA {json}`) — campo NOVO
- `mb_sprites_takes`: MB estimados dos sprites de takes que agora ficam permanentes.
### RESUMO (linha `RESUMO {json}`) — chave NOVA
- `sprites_takes_mb`: tamanho REAL em disco de `sprites/takes/` (as chaves de pilha
  ouro/variacao/duvida/lixo continuam iguais).

### `vibe_projeto.json` — secao NOVA `curadoria`
```json
"curadoria": {"overrides": [{"src": "105_0001", "in": 12.3, "pilha": "ouro", "ts": 1751500000}]}
```
Reclassificacao manual da aba TAKES (last-wins por take = src+round(in,1)).

### CLI NOVO: `reclassificar.py`
`py -3.12 brain/reclassificar.py --manifest <manifest.json>
   [--memoria <vibe_projeto.json>] [--set "src@in=pilha" ...] [--overrides <json>]
   [--reorganizar --saida <xml> --ordem cronologica|tema]`
Grava os overrides em `curadoria.overrides`, reaplica as pilhas no manifest
(regravando-o; take migra de/para `lixo[]`) e, com `--reorganizar`, regera o XML
4-tracks reusando `reorganizar.montar_pilhas` + `decupar_ouro.gerar_xml`.
stdout: `PROGRESS k/n`, `AVISO ...`, `XML <path>`, `RESUMO {json}`.
