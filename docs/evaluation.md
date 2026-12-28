# 2.0.0-alpha.2 · Local model evaluation

**Português** — Execute `node examples/evaluate-offline.mjs` para ver uma comparação simulada sem chave. Para habilitar as duas ferramentas no cliente MCP, acrescente `--evaluation` depois do caminho de server.mjs. A prévia é local. Confira o plano e autorize cada execução no cliente. O diagnóstico consulta o catálogo. Apenas a execução solicita gerações. O limite de saída não inclui entradas nem representa um teto financeiro. O resultado é exploratório e vale para os casos escolhidos.

## Offline trial

From the repository root with Node.js 22+, run `node --test` and `node examples/evaluate-offline.mjs`. Predictions in the demo are scripted. Never cite them as model performance.

## Local stdio only

Append `--evaluation` to the existing client arguments, e.g. `["C:/projects/nvidia-build-nim-mcp/server.mjs", "--evaluation"]`. Restart the client. The server exposes seven tools. Without the flag, or via the hosted adapter, the original five remain available. Remove the flag and restart to roll back.

Keep the process private to one user. Use your client's approval controls for every execution. The server checks a one-use plan and matching caps, but cannot authenticate human consent from a tool argument. Never give untrusted agents unattended access to a key.

## Alpha 2 · Diagnóstico e limites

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
  "cases":["J01","J02","J03"],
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
{"models":["nvidia/nemotron-3.5-lightning-30b-a3b","minimaxai/minimax-m3.1-flash"],"cases":["J01","J02","J03"],"max_tokens":128}
```

No network access. Choose two or three distinct documented IDs and one to three distinct cases from one family in [the synthetic suite](../evaluation/pt-BR.json). J01–J04 test JSON extraction with exact keys, values and types. C01–C04 require integer cents. L01–L04 require a literal accounting answer. For a single leading minus use ASCII minus. Outer whitespace is ignored. The preview returns prompts, model order, parameter defaults, a plan ID and limits. The live catalog can differ from the local registry.

## 2. Execute with evaluate_models

Only after reviewing the preview and approving quota use, supply its exact limits and ID in the same process within five minutes. A new preview replaces the previous one. A failed confirmation with the correct ID consumes the plan. Generate a fresh preview to change any parameter.

```json
{"action":"execute","plan_id":"<plan.plan_id>","confirm":true,"max_generations":6,"max_output_tokens":768}
```

The example requests up to six sequential generations of 128 output tokens each. Input tokens are extra. The tool checks the catalog once before inference. Only case prompts go to the model. The error policy below applies. There are no automatic retries. Cancellation attempts to abort pending HTTP work. Previously issued requests can consume quota. Each remote request has its own timeout, so client timeouts should account for the full batch.

Inspect partial, stopped and rows even when ok is true (a report was produced). Rows distinguish correct, wrong, invalid_format, truncated, incomplete, error and skipped. The JSON report excludes raw answers, prompts and keys. Field flags show which JSON values matched. Token totals cover only rows with reported total_tokens. The median covers completed calls, including network time.

## 3. Ask recommend_model

```json
{"report_id":"<report_id>"}
```

Only the latest report is kept in memory. No additional requests. Three paired, complete cases are required. A unique leader by exact matches wins for this sample only. Ties, missing responses and small samples return a null model and a reason. An invalid format counts as a completed miss. No automatic switching, pricing, or judgment of free-form text.
