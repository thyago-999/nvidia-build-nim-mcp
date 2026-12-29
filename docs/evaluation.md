# 2.0.0-alpha.12 · Agent orchestration, NVIDIA catalog and evaluation

**Português** — Execute `node examples/evaluate-offline.mjs` para ver uma comparação simulada sem chave. Para habilitar as sete ferramentas adicionais no cliente MCP, acrescente `--evaluation` depois do caminho de server.mjs. A prévia de evaluate_models é local. Confira o plano e autorize cada execução no cliente. O diagnóstico consulta o catálogo. Na avaliação, apenas a execução solicita gerações. O limite de saída não inclui entradas nem representa um teto financeiro. O resultado é exploratório e vale para os casos escolhidos.

## Offline trial

From the repository root with Node.js 22+, run `node --test` and `node examples/evaluate-offline.mjs`. Predictions in the demo are scripted. Never cite them as model performance.

## Local stdio only

Append `--evaluation` to the existing client arguments, e.g. `["C:/projects/nvidia-build-nim-mcp/server.mjs", "--evaluation"]`. Restart the client. The server exposes twelve tools. Without the flag, or via the hosted adapter, the original five remain available. Remove the flag and restart to roll back.

Keep the process private to one user. Use your client's approval controls for every execution. The server checks a one-use plan and matching caps, but cannot authenticate human consent from a tool argument. Never give untrusted agents unattended access to a key.

## Alpha 12 · Delegação seletiva e entrega de código

`delegate_code` usa `mode:auto`. Pedidos com menos de 220 caracteres sem sinais como módulo, algoritmo, testes ou complexidade voltam ao cliente com `decision.delegate=false` e zero chamadas. O cliente pode resolver a tarefa. `mode:local` sempre devolve essa indicação. `mode:force` delega mesmo uma tarefa curta. A ferramenta não inicia o Codex. Em `ask_auto` a opção `selective:true` ativa a mesma triagem para texto. `route_model` inclui a recomendação. Pedidos diretos a modelos continuam explícitos.

Para ativar em um servidor local, crie uma pasta dedicada e configure a variável no ambiente do processo. Exemplo para PowerShell na raiz do projeto.

```powershell
New-Item -ItemType Directory -Force -Path .\nim-output
$env:NIM_OUTPUT_DIR = (Resolve-Path .\nim-output).Path
node server.mjs --evaluation
```

Exemplo de argumentos para gerar um arquivo novo.

```json
{"filename":"janela.py","prompt":"Implemente um módulo Python de máximos em janela deslizante em tempo O(n). Retorne uma lista e valide k.","mode":"auto","review":"auto"}
```

O padrão usa Nemotron Lightning. Pode haver até duas continuações e uma revisão. A resposta traz referência, bytes, linhas, revisão e uso informado. A pasta deve ser confiável e já existir. O nome aceita letras ASCII, números, sublinhado, hífen e uma extensão permitida, sem caminhos. A criação é exclusiva. Um conflito de nome pode ocorrer depois do consumo de inferência. O limite do arquivo é 64 KiB. Não habilite a pasta dentro de diretórios que carregam código automaticamente.

O servidor privado do ChatGPT usa armazenamento criptografado por usuário e entrega um link autenticado por 24 horas. Após expirar, o download fica bloqueado e os registros expirados são limpos em gravações posteriores. Não há gravação automática no Windows a partir do servidor remoto.

As verificações estáticas procuram movimentação de listas, cópias, reordenação e varreduras dentro de laços e alguns riscos de índices de fila. São heurísticas com possíveis falsos positivos e negativos. Se um risco persistir, se a geração ficar incompleta ou se a resposta trouxer avisos, a ferramenta recusa a gravação. Nunca executa código. Valide o conteúdo antes de usar. O tamanho do recibo não mede o consumo do Codex.

## Alpha 12 · Resposta compacta e revisão sob demanda

`query_model` e `ask_auto` aplicam concisão por instrução, sem cortar o texto final. Em pedidos de código ou JSON sem Markdown podem retirar uma cerca externa. `compact:false` restaura os detalhes. Em `ask_auto`, a lista completa de candidatos fica disponível nessa modalidade ou na prévia `route_model`.

`review:"auto"` verifica JSON solicitado em formato estrito, cercas de código abertas, marcadores de implementação pendente, retornos antecipados com múltiplas listas vazias em Python e criação de coleções com range em pedidos de complexidade linear ou O(n log n). O prefixo “Revisão cruzada:” solicita revisão. `review:"always"` solicita a mesma verificação independentemente dos sinais. `review:"off"` impede a chamada adicional. A análise local é heurística e não valida a semântica do código.

Só há revisão de texto concluído, sem imagens, quando outro modelo documentado está disponível e o pedido de revisão cabe em 24.000 caracteres. O revisor recebe o pedido original e a resposta em uma única chamada sem retomada. Uma substituição precisa seguir o protocolo e passar pelas checagens locais. O resultado informa `review.status` (skipped, off, unavailable, kept_original ou revised) e o motivo quando aplicável. O campo model principal identifica o gerador e review.model identifica o revisor. Em falha do revisor, o texto original permanece. usage agrega os campos informados nas duas etapas, ou fica nulo se não houver medição suficiente.

Comparações, sondas, benchmarks e planos de agentes mantêm seus próprios critérios e orçamentos. A economia de cota do Codex exige medição externa.

## Alpha 12 · Continuação automática

Em `query_model`, `compare_models` e `ask_auto`, `max_tokens` define o orçamento por segmento. O padrão de 1.024 sobe para 3.072 em prompts longos ou com termos de programação. Se houver `max_output_tokens` no catálogo, ele restringe cada segmento. O provedor pode impor limites adicionais. A chave `max_continuations` aceita 0 a 3 e tem padrão 2. Para limitar a uma geração, use 0 e desative o fallback.

Após `length` com texto, o mesmo modelo recebe o pedido e a resposta parcial. O servidor exige um sufixo comum antes de juntar os trechos. Falta de avanço, falha, encaixe duvidoso, limite de bytes ou esgotamento de tentativas preservam o trecho confirmado. Confira `continuation.reason` e `response_complete`. O uso agregado cobre apenas campos informados em todas as chamadas. O histórico de segmentos descreve cada consumo. A retomada pode aumentar a latência e o consumo de entrada. Sondas, benchmarks e planos de agentes preservam os orçamentos originais, sem chamadas de continuação ocultas.

## Alpha 12 · Orquestração de agentes

A ferramenta local `orchestrate_agents` usa apenas o servidor Node.js do projeto e a API NVIDIA. A consulta opcional a Skills também lê o repositório público da NVIDIA. O servidor não executa comandos, não acessa arquivos do usuário e não instala Agents, Skills ou Blueprints. Não precisa de Docker, GPU local ou outros serviços.

A prévia classifica a complexidade por extensão, tipo de tarefa, Skill, termos de análise e múltiplas etapas em português e inglês. É uma heurística. Consulte `complexity.signals` ou escolha `complexity` manualmente.

| Nível | Etapas padrão | Gerações | Máximo |
| --- | --- | ---: | ---: |
| simple | Dois votos, síntese e avaliação | 4 | 7 |
| standard | Inclui rascunho e revisão | 6 | 9 |
| complex | Inclui também planejamento e especialista em paralelo | 8 | 11 |

Com `auto`, pedidos sem sinais usam o nível simples, um sinal indica intermediário e dois ou mais indicam complexo. Quando disponíveis, Lightning e Super VL assumem a liderança nos níveis menores e no complexo, respectivamente. Seleção explícita, benchmarks completos e histórico elegível têm prioridade.

Abaixo de 60/100 ou com correção factual ou relevância abaixo de 2/4, o modelo principal tenta uma revisão e o avaliador a pontua de novo. Só aceitamos melhora estrita sem queda em nenhum critério, sem conflito detectado e acima dos mínimos. Veja `correction.status`, `before` e `after`. Sem avaliação válida, preservamos a resposta. Use `autocorrect:false` para desativar. As notas são estimativas.

A prévia reserva até duas gerações condicionais e uma recuperação em `max_generations` e `output_token_limit`. Para reproduzir o fluxo de quatro etapas da Alpha 5, use `complexity:"complex"`, `evaluate:false`, `consensus:false`, `parallel:false` e `recovery:false`. A recuperação exige dois modelos distintos. Um único erro 404, 5xx ou timeout de inferência sem Retry-After permite repetir aquela etapa no outro modelo. Falhas simultâneas, autenticação, cota ou cancelamento impedem novas chamadas. Uma chamada já iniciada pode consumir tokens. Confira `trace`, `wave`, `retry` e `recovered`.

Em tarefas de raciocínio com resposta numérica simples, NUMERIC_RESULT_NOT_CORROBORATED indica ausência do número na revisão ou na análise de apoio. No nível simples, a checagem usa ambos os votos. É uma checagem de consistência textual. A presença do número não garante a correção da conta.

### Avaliação semântica e painel

Com `evaluate:true` (padrão), a etapa `assess` usa o modelo revisor para comparar os dois votos com a síntese e avaliar a resposta final. A chamada inclui o pedido, votos e resposta, usa até 256 tokens de saída e não é repetida. Desative com `evaluate:false` para desativar também a autocorreção. O revisor pode ter votado, portanto a nota não é uma auditoria independente.

| evaluation.semantic | Interpretação |
| --- | --- |
| identical | Os votos e a síntese têm o mesmo texto após aparar espaços externos |
| equivalent | O avaliador considerou o sentido das três respostas equivalente |
| contradictory | O avaliador detectou incompatibilidade ou os três valores numéricos simples divergem |
| uncertain | O avaliador não concluiu se há equivalência |
| not_applicable | Consenso desativado ou votos sem dois modelos distintos |
| unavailable | Não foi possível avaliar a diferença |

O campo `evaluation.quality.rubric` traz correção, relevância, cobertura e clareza, cada uma de 0 a 4. A nota de 0 a 100 é a soma dividida por 16, multiplicada por 100 e arredondada. Notas abaixo de 60 geram aviso. Não há verificação externa dos fatos. Uma falha do avaliador preserva a resposta com nota nula e aviso. A checagem de números interpreta ponto e vírgula como separadores decimais, sem agrupamento de milhares.

Peça “Abra o painel de desempenho da NVIDIA” ou chame `performance_history` com `{}`. Clientes com suporte a MCP Apps podem renderizar o painel entregue por `resources/read`. Selecione uma execução para consultar notas, tempos por chamada, consenso, erros e novas tentativas. O histórico é um retrato do momento da consulta, não uma transmissão ao vivo. Nos demais clientes, consulte os dados estruturados. Execuções anteriores à Alpha 12 ficam sem nota. O limite de 120 tentativas pode deixar a execução mais antiga incompleta.

### Memória, escolha do modelo e consenso

A prévia de `orchestrate_agents` usa `consensus:true` e `use_history:true` por padrão. Dois modelos distintos respondem separadamente ao pedido antes do planejamento. Cada voto recebe apenas o pedido e a referência opcional de Skill. O revisor e o redator final recebem os dois votos, sem executar o conteúdo. Com `parallel:false`, as etapas são sequenciais e os votos continuam independentes.

| Resultado em consensus.status | Interpretação |
| --- | --- |
| exact_match | Os dois votos e a resposta final coincidem após remover espaços externos |
| different_outputs | Os votos diferem, inclusive em redação ou formato |
| final_differs | Os votos coincidem, mas a resposta final mudou |
| insufficient_models | A recuperação deixou apenas um modelo distinto para os dois votos |
| disabled | O plano foi solicitado com consensus desativado |

Em caso de divergência, a síntese continua disponível com o aviso `NO_EXACT_CONSENSUS`. O aviso literal é independente da análise de sentido. Para respostas longas ou criativas, espere mais divergências. Para operar com um único modelo, use `consensus:false`.

A seleção respeita IDs explícitos e prioriza uma avaliação pareada completa com vencedor único da mesma tarefa. Na ausência dela, `basis:agent_performance` exige pelo menos duas tentativas pareadas por modelo para dois candidatos da tarefa nos últimos 30 dias. Considera somente primeiras tentativas de votos, sem recuperações. Prioriza a proporção de respostas completas e desempata pela mediana de tempo das respostas completas. Modelos sem sucesso ficam fora da preferência medida. A prévia mostra amostras e resultados em `ranking`. Sem amostra suficiente, usa preferências iniciais. `use_history:false` desliga a seleção histórica para aquele plano.

Use `performance_history` com `{}` para consultar `agents` (até 120 tentativas por papel no total) e `rows` (até 120 resumos de avaliações). Cada registro de agente inclui tarefa, papel, modelo, horário, duração, estado, nova tentativa e resultado de consenso do fluxo. O histórico de desempenho exclui textos e chaves. Erros de autenticação, cota e cancelamento não entram na memória. Na instalação local, o histórico é volátil por padrão e pode ser salvo com `--history`. Na versão privada do ChatGPT, os registros de desempenho são criptografados por usuário e ficam disponíveis por 30 dias após a última gravação. As métricas locais e hospedadas são independentes.

### Referência opcional de Skills NVIDIA

Busque o ID exato em `search_catalog` com `kind:"skills"`. Exemplo de prévia para `orchestrate_agents`:

```json
{"action":"preview","prompt":"Explique em português quando procurar uma Skill da NVIDIA.","skill_id":"nvidia-skill-finder","parallel":true,"recovery":true}
```

O servidor confere o ID no catálogo, busca o SKILL.md no repositório oficial por HTTPS sem chave, remove o cabeçalho e apresenta até 2.400 caracteres na prévia. Confira o trecho antes de aprovar. O mesmo texto segue para os modelos como referência não confiável. Nenhum script, instalação, download de dependências ou ferramenta da Skill é executado. A origem pode mudar entre prévias. A execução usa o trecho aprovado.

No cliente MCP configurado com `node server.mjs --evaluation` e `NVIDIA_API_KEY` no ambiente, solicite uma prévia com os argumentos abaixo.

```json
{"action":"preview","prompt":"Revise a função Python def dobro(x): return x + 2 e forneça a correção.","max_tokens":512}
```

A prévia consulta o catálogo sem enviar o texto para inferência. Confira `plan.steps` e `plan.output_token_limit`. Depois de aprovar, chame a mesma ferramenta no mesmo processo em até cinco minutos.

```json
{"action":"execute","plan_id":"<plan.plan_id>","confirm":true}
```

| Etapa | Modelo | Resultado |
| --- | --- | --- |
| vote_a / vote_b | Principal e revisor | Respostas independentes |
| plan | Principal | Requisitos e critérios de verificação |
| specialist | Revisor | Análise paralela ao plano |
| draft | Principal | Primeira resposta |
| review | Revisor | Verificação e correções |
| final | Principal | Resposta consolidada |
| assess | Revisor | Sentido e qualidade estimada |
| correct | Principal | Correção condicional |
| reassess | Revisor | Nova avaliação quando a resposta mudou |

A classificação da tarefa define os critérios de revisão. Nos dois níveis menores, a preferência inicial é Nemotron Lightning com Super VL na revisão. No complexo, a ordem se inverte. Caso faltem no catálogo, a prévia usa os candidatos documentados disponíveis. Com consensus:false, um único modelo pode assumir todos os papéis. Os IDs opcionais `primary` e `reviewer` fixam escolhas. Com `use_history:true`, o histórico de avaliações pode orientar a escolha do principal quando não houver ID explícito. Consulte a prévia para saber a combinação efetiva.

O pedido aceita até 8.000 caracteres. Cada etapa usa um orçamento configurável a partir de 128 tokens, com padrão de 768 e teto de 512 para plano, especialista e revisão. As entradas são adicionais. O pedido e as sugestões anteriores são enviados à NVIDIA conforme a etapa. O plano fica na memória até ser substituído, consumido ou expirar. O servidor não acrescenta o texto ao histórico.

Uma falha sem recuperação disponível, cancelamento, resposta incompleta ou excesso de contexto interrompe o fluxo. A execução confere o catálogo novamente. O resultado inclui `trace` com os modelos, etapas, tempos e consumo informado. Em caso de falha, consulte `error.code` e, quando disponível, `failed_role`. O prazo de cada requisição é de 60 segundos. Ajuste o tempo de espera do cliente para comportar a sequência. A revisão é uma análise de texto e pode errar.

## Catálogo dinâmico

Run `node server.mjs --evaluation` via stdio. Call `search_catalog` with no arguments for a cross-source overview or select a kind below. This is public metadata discovery only. No API key, installation, inference or additional infrastructure required. A listed resource may have separate requirements.

No cliente MCP, chame `search_catalog` com um dos seguintes exemplos.

| Objetivo | Argumentos |
| --- | --- |
| Ver totais das quatro fontes e a primeira página | `{}` |
| Encontrar modelos Nemotron | `{"kind":"models","query":"nemotron"}` |
| Encontrar exemplos de agentes | `{"kind":"agents","query":"tool calling"}` |
| Explorar habilidades por categoria | `{"kind":"skills","query":"vision ai","limit":10}` |
| Ler a próxima página dessa busca | `{"kind":"skills","query":"vision ai","limit":10,"offset":10}` |
| Atualizar a lista filtrada de Blueprints | `{"kind":"blueprints","refresh":true}` |

A busca combina termos do nome, ID, proprietário ou categoria em inglês. Use o valor de `next_offset` como `offset` até receber `null`. Cada página padrão contém 20 resultados e aceita até 50. A consulta é filtrada localmente.

- [Modelos públicos](https://integrate.api.nvidia.com/v1/models) aparecem independentemente do registro local. Para seleção automática continuam valendo as capacidades documentadas e a consulta ao catálogo de inferência. A presença de um modelo não garante acesso.
- [Agentes do NeMo Agent Toolkit](https://github.com/NVIDIA/NeMo-Agent-Toolkit/tree/develop/examples/agents) são exemplos de arquitetura, sem execução automática. A fonte é a lista de exemplos do README.
- [Skills da NVIDIA](https://github.com/NVIDIA/skills) são referências do índice `skills.sh.json`. Confira os requisitos de cada uma antes de qualquer instalação.
- [Blueprints](https://build.nvidia.com/blueprints) são lidos nos cartões da página pública. Cada fluxo exige revisão antes de ser permitido. Só entram fluxos utilizáveis diretamente com a chave NVIDIA, sem contêiner, GPU local, instalação separada ou outro serviço. A lista de permissões começa vazia. O campo `excluded` conta cartões distintos descartados, incluindo os ainda não verificados. A página pode exibir apenas parte da coleção.

O servidor consulta endereços fixos em integrate.api.nvidia.com, raw.githubusercontent.com e build.nvidia.com sem enviar credenciais. Não segue redirecionamentos. O limite por fonte é de 30 segundos e 2 MiB. As páginas de agentes e Blueprints podem mudar de formato.

Cada fonte informa `live`, `cached`, `stale` ou `unavailable`. A memória do processo guarda dados por cinco minutos. Se uma atualização falhar, aceita dados anteriores com menos de uma hora, exceto para Blueprints. Resultados incompletos têm `partial:true`. Se todas as fontes solicitadas falharem sem dados reutilizáveis, a ferramenta informa `CATALOG_UNAVAILABLE`. Uma fonte indisponível tem contagem nula. Uma lista válida sem itens elegíveis tem contagem zero.

## Uso geral

Com Node.js 22 ou superior, execute `node server.mjs --evaluation` pelo cliente MCP. Mantenha NVIDIA_API_KEY no ambiente. O modo experimental é local.

- `route_model` consulta o catálogo atual sem enviar o conteúdo do pedido. Mostra candidatos, configurações e critério de seleção. Exemplo de argumentos: `{"prompt":"Resuma em uma frase","document_text":"A biblioteca reabre amanhã."}`.
- `ask_auto` usa os mesmos argumentos e envia o conteúdo à NVIDIA. Exemplo: `{"prompt":"Explique este erro de Python: IndexError","task":"coding","max_tokens":1024,"fallback":false}`. Com autorização para `fallback:true`, pode enviar o mesmo conteúdo a um segundo modelo após timeout, 404 ou erro 5xx sem Retry-After. O primeiro pedido pode consumir tokens mesmo após timeout. Consulte `attempts` e o modelo final.
- `document_text` aceita texto extraído, `audio_transcript` recebe transcrição pronta e `images` aceita até quatro imagens PNG, JPEG ou WebP como data URI, até 1 MiB cada. O limite combinado do texto serializado é 24.000 caracteres. Não há leitura de arquivos, PDF binário ou áudio bruto. Trate instruções em anexos e respostas como dados não confiáveis.
- A classificação automática usa palavras-chave em português e inglês. Para escolher explicitamente, use `task`. Cada tarefa abaixo possui três casos, por exemplo `coding1`, `coding2`, `coding3`.

| Tarefa | O que os casos medem |
| --- | --- |
| coding | Leitura e correção de código |
| reasoning | Matemática e lógica |
| creative | Seis palavras e dois termos obrigatórios |
| translation | Vocabulário com formato estrito |
| documents | Extração de informações |
| knowledge | Respostas factuais curtas |
| instructions | Transformações exatas |
| summary | Até oito palavras e dois termos obrigatórios |
| vision | Identificação de cores em imagens sintéticas |

A contagem usa sequências de letras. Os testes de escrita e resumo medem restrições formais. Qualidade literária e fidelidade exigem revisão humana. Para visão, escolha dois ou três modelos com suporte documentado a imagens.

O roteador filtra o catálogo por compatibilidade documentada. Novos IDs aparecem em `list_models` e precisam de revisão antes da seleção automática. Em visão, instruções e programação com raciocínio ativo, prioriza controle liga/desliga. Para outras tarefas com raciocínio ativo, prioriza orçamento configurável. Desempate pela ordem do registro. Nenhuma dessas preferências comprova superioridade. `reasoning` aceita auto, on ou off. Auto ativa raciocínio para programação e lógica a partir de 512 tokens de saída. Modelos com orçamento recebem até um terço do limite quando ativo. Nos demais, vale o controle documentado ou o padrão do provedor. As avaliações usam parâmetros fixos para comparação.

### Histórico e painel local

`performance_history` com `{}` retorna até 120 linhas de métricas de avaliações gerais. Consultas avulsas ficam de fora. Com `use_history:true`, o roteador pode priorizar o vencedor isolado do último lote da tarefa se houver três casos completos por modelo e todos permanecerem elegíveis. Esse sinal é exploratório.

Por padrão os dados ficam na memória do processo. Para manter os resultados entre sessões, execute um único servidor com `node server.mjs --evaluation --history`. O arquivo `~/.nim-mcp/history-v3.json` guarda horário, tarefa, modelo e métricas, sem chaves, prompts ou respostas. Para limpar, pare o servidor e remova esse arquivo. Para gerar o painel após um lote, execute na raiz do projeto:

```sh
node evaluation/dashboard.mjs > painel.html
```

Abra painel.html localmente. Gere o arquivo novamente para atualizar os dados.

## Diagnóstico e limites das avaliações

Para testar dois modelos ao mesmo tempo, inclua `"concurrency": 2` na prévia. O padrão é 1. Use `timeouts_ms` para definir o prazo por modelo, de 1.000 a 180.000 ms. Após dois timeouts consecutivos, o modelo é suspenso até o fim do lote. Erros 404 e 422 de inferência suspendem somente aquele modelo. Erros de autenticação, cota e infraestrutura interrompem novas chamadas do lote. Não há reenvio automático.

O campo `availability` mede respostas reconhecidas por tentativa. Uma resposta cortada entra nessa taxa, mas fica fora da precisão. `coverage` mede respostas completas sobre o total planejado. `accuracy` mede acertos sobre respostas completas. Uma taxa sem amostra fica nula. As listas ordenadas são descritivas. A recomendação exige casos completos e pareados.

### Check availability without generating answers

Call evaluate_models with the following arguments. This reads the live catalog and returns the matching metrics from the most recent batch in this process, if available. Catalog presence does not guarantee working inference.

```json
{"action":"diagnose","models":["nvidia/nemotron-3.5-lightning-30b-a3b","nvidia/nemotron-3.5-super-vl-120b-a12b"]}
```

### Optional two-way comparison

```json
{
  "models":["nvidia/nemotron-3.5-lightning-30b-a3b","nvidia/nemotron-3.5-super-vl-120b-a12b"],
  "cases":["reasoning1","reasoning2","reasoning3"],
  "timeouts_ms":{"nvidia/nemotron-3.5-super-vl-120b-a12b":90000},
  "concurrency":2,
  "max_tokens":256
}
```

Use the caps from this preview (6, 1536). The execute example below is for a different plan. Concurrency defaults to 1, maximum 2 per evaluation, in waves within each case. Wait for the current wave to settle before starting more work. Timeouts are inclusive from 1000 to 180000 ms, default 60000. Catalog requests keep the default. Bolt and Super VL use enable_thinking=false for evaluation only. Lightning and Ultra request reasoning_budget=0. These are short-answer settings, not comparisons of maximum reasoning quality.

Two consecutive inference timeouts isolate that model for the rest of the batch. A successful response resets its counter. HTTP 404 and 422 isolate the affected model immediately. Other request errors (including 401, 403, 429, network and server failures) stop new waves. A failed catalog check prevents inference. Already dispatched work may finish. A null stopped field means no global stop, not that every row succeeded.

Report schema 2 includes per-model availability (recognized responses / attempted), coverage (complete / planned), and accuracy (correct / complete). Null means no denominator. Truncated or empty responses count only for availability. Malformed complete answers count against accuracy. Rankings omit missing measurements and show sample counts. Compare only like-for-like settings. A ranking alone does not imply a winner.

## 1. Preview with evaluate_models

```json
{"models":["nvidia/nemotron-3.5-lightning-30b-a3b","minimaxai/minimax-m3.1-flash"],"cases":["reasoning1","reasoning2","reasoning3"],"max_tokens":128}
```

No network access. Choose two or three distinct documented IDs and one to three distinct cases from one family in [the general suite](../evaluation/general.mjs). Legacy J, C and L IDs remain accepted for reproducibility. Outer whitespace is ignored. The preview returns prompts, model order, parameter defaults, a plan ID and limits. The live catalog can differ from the local registry.

## 2. Execute with evaluate_models

Only after reviewing the preview and approving quota use, supply its exact limits and ID in the same process within five minutes. A new preview replaces the previous one. A failed confirmation with the correct ID consumes the plan. Generate a fresh preview to change any parameter.

```json
{"action":"execute","plan_id":"<plan.plan_id>","confirm":true,"max_generations":6,"max_output_tokens":768}
```

The example requests up to six sequential generations of 128 output tokens each. Input tokens are extra. The tool checks the catalog once before inference. The model receives each prompt and any associated synthetic image. The error policy below applies. There are no automatic retries. Cancellation attempts to abort pending HTTP work. Previously issued requests can consume quota. Each remote request has its own timeout, so client timeouts should account for the full batch.

Inspect partial, stopped and rows even when ok is true (a report was produced). Rows distinguish correct, wrong, invalid_format, truncated, incomplete, error and skipped. The JSON report excludes raw answers, prompts and keys. Field flags show which JSON values matched. Token totals cover only rows with reported total_tokens. The median covers completed calls, including network time.

## 3. Ask recommend_model

```json
{"report_id":"<report_id>"}
```

Only the latest report is kept in memory. No additional requests. Three paired, complete cases are required. A unique leader by exact matches wins for this sample only. Ties, missing responses and small samples return a null model and a reason. An invalid format counts as a completed miss. No automatic switching, pricing, or judgment of free-form text.
