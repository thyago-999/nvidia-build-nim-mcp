# 2.0.0-alpha.1 · Local model evaluation

**Português** — Execute `node examples/evaluate-offline.mjs` para ver uma comparação simulada sem chave. Para habilitar as duas ferramentas no cliente MCP, acrescente `--evaluation` depois do caminho de server.mjs. A prévia é local. Confira o plano e autorize cada execução no cliente. Somente a execução usa a API. O limite de saída não inclui entradas nem representa um teto financeiro. O resultado é exploratório e vale para os casos escolhidos.

## Offline trial

From the repository root with Node.js 22+, run `node --test` and `node examples/evaluate-offline.mjs`. Predictions in the demo are scripted. Never cite them as model performance.

## Local stdio only

Append `--evaluation` to the existing client arguments, e.g. `["C:/projects/nvidia-build-nim-mcp/server.mjs", "--evaluation"]`. Restart the client. The server exposes seven tools. Without the flag, or via the hosted adapter, the original five remain available. Remove the flag and restart to roll back.

Keep the process private to one user. Use your client's approval controls for every execution. The server checks a one-use plan and matching caps, but cannot authenticate human consent from a tool argument. Never give untrusted agents unattended access to a key.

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

The example requests up to six sequential generations of 128 output tokens each. Input tokens are extra. The tool checks the catalog once before inference. Only case prompts go to the model. Provider errors stop the batch without retries. Cancellation attempts to abort pending HTTP work. Previously issued requests can consume quota. Each remote request has its own timeout, so client timeouts should account for the full batch.

Inspect partial, stopped and rows even when ok is true (a report was produced). Rows distinguish correct, wrong, invalid_format, truncated, incomplete, error and skipped. The JSON report excludes raw answers, prompts and keys. Field flags show which JSON values matched. Token totals cover only rows with reported total_tokens. The median covers completed calls, including network time.

## 3. Ask recommend_model

```json
{"report_id":"<report_id>"}
```

Only the latest report is kept in memory. No additional requests. Three paired, complete cases are required. A unique leader by exact matches wins for this sample only. Ties, missing responses and small samples return a null model and a reason. An invalid format counts as a completed miss. No automatic switching, pricing, or judgment of free-form text.
