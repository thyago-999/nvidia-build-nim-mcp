# NVIDIA Build/NIM MCP

[2.0 Alpha 12 · Orchestrate agents, search the NVIDIA catalog and evaluate models](docs/evaluation.md)
[Claude Code / Claude Desktop · Windows](docs/claude.md)

**English** · [Português (Brasil)](README.pt-BR.md) · [Report a bug](https://github.com/thyago-999/nvidia-build-nim-mcp/issues/new?template=bug.yml) · [Request a feature](https://github.com/thyago-999/nvidia-build-nim-mcp/issues/new?template=feature.yml)

![NVIDIA Build/NIM MCP · stdio → HTTPS](docs/flow.svg)

Compare two or three models on the same prompt from an MCP client. This independent server can also search the NVIDIA Build catalog, check your connection, select a compatible model and send text or images. It is unaffiliated with NVIDIA and OpenAI.

## See a comparison without an API key

Use Node.js 22 or newer. No package installation is required.

```sh
git clone https://github.com/thyago-999/nvidia-build-nim-mcp.git
cd nvidia-build-nim-mcp
node examples/compare-offline.mjs
node --test
```

The [demo](examples/compare-offline.mjs) runs the real `compare_models` tool against a simulated catalog and two fixed responses. It makes no network calls.

```text
OFFLINE DEMO | Simulated answers
Explain cash flow in one sentence.
Example 1: Cash flow tracks money coming into and going out of a business.
Example 2: If a shop collects $500 and pays $350 this week, its net cash flow is +$150.
```

## Connect a local client

Choose a client with stdio support. For real requests, obtain your own key from [NVIDIA Build](https://build.nvidia.com/) and use a secret manager to pass NVIDIA_API_KEY to the server process. Keep the key out of chat, source files, screenshots and logs.

For clients using mcpServers, replace the path below with the absolute path on your machine. On Windows, forward slashes also work in JSON paths.

```json
{
  "mcpServers": {
    "nvidia-build-nim": {
      "command": "node",
      "args": ["C:/projects/nvidia-build-nim-mcp/server.mjs"]
    }
  }
}
```

Restart the client. Running server.mjs alone waits for JSON-RPC input and does not open a web page.

## First comparison

1. Call `test_connection` with `{}`. This checks the key configuration and catalog. Use `{"probe":true}` only if you want an inference request.
2. Call `list_models` with `{"limit":10}`. Choose two model IDs available to your account. A catalog listing does not guarantee access.
3. For automatic selection, try `select_model` with `{"with_images":false}`. It picks a documented candidate available in the catalog.
4. Try `query_model` with `{"model":"ID_A","prompt":"Explain cash flow in one sentence.","max_tokens":128}`.
5. Try `compare_models` with `{"models":["ID_A","ID_B"],"prompt":"Explain cash flow to a small business owner in one sentence."}`.

Replace ID_A and ID_B with real IDs. Compare clarity and correctness yourself. Timing includes network latency. Usage is shown only when returned by NVIDIA. Requests run sequentially and each generation uses your account quota.

## Read a live comparison

Check each entry in `results`. A successful request can still contain incomplete responses. Check `partial`, then inspect each model’s `response_complete`, `finish_reason` and any `error.code`. Compare `content` first. Use `elapsed_ms` for observed time and `usage` for reported tokens. Missing usage is not zero.

| Symptom | Next step |
| --- | --- |
| No tools appear | Check the absolute path, run `node --version` in the client environment and restart the client. |
| Catalog works but inference fails | Check that the server inherited the key. Catalog access alone does not verify authentication. |
| A result says `SKIPPED` | Inspect the earlier error before retrying. Previous generations can count against quota. |

## Alpha 12 · Selective delegation and file output

With local stdio, set `NIM_OUTPUT_DIR` to an existing, trusted output directory to expose `delegate_code`. The tool writes a new file exclusively, never executes it and returns a reference without the source. The private ChatGPT deployment uses authenticated downloads valid for 24 hours. Short requests stay local by default. See [usage and safeguards](docs/evaluation.md).

## Compact responses

Direct and automatically routed answers default to `compact:true` and `review:"auto"`. The server can send the request and completed text to one other NVIDIA model if a format check fails, code looks unfinished or a cross-review is requested. Use `review:"off"` to prevent this or `"always"` to request it. Use `compact:false` for full metadata. Shorter replies may reduce context size, but do not measure Codex usage.

## Limits and privacy

- Up to 24,000 prompt characters. `max_tokens` is the per-segment budget, subject to NVIDIA limits. Defaults are 1,024 or 3,072 depending on the prompt. The previous 4,096 ceiling is removed.
- `query_model`, `compare_models` and `ask_auto` can resume visible outputs cut by length. `max_continuations` defaults to 2 per model (0 disables, maximum 3). Each continuation resends prior text and consumes quota. Inspect `response_complete`, `continuation` and `segments`. A matched suffix cannot guarantee semantic correctness.
- Use `select_model` with `{"with_images":true}` for image input. Supply up to four PNG, JPEG or WebP base64 data URIs in the images array, up to 1 MiB each. Remote image URLs are not fetched.
- Up to 12 tool calls per minute and two concurrent calls per local process. Remote requests default to 60 seconds. The opt-in evaluator supports per-model timeouts. Failed requests are not retried by the continuation loop.
- Inference goes to NVIDIA. Your client may also process the content. Use synthetic examples for testing.
- For a private HTTPS deployment, see [deployment notes](docs/hosting.md) and [security guidance](SECURITY.md). The hosted adapter requires your own authentication and storage.

## Feedback

Report your OS, Node version, MCP client, tool name, expected result and actual result. Remove keys and personal data. Follow SECURITY.md for sensitive reports.
