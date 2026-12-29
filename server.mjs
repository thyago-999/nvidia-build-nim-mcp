import { handleMcp, createNvidiaClient } from './nvidia.mjs';
import { once } from 'node:events';

// MCP over stdin/stdout. No listening socket, persistent logs or credential file.
const maxBytes = 6_000_000;
const env = { NVIDIA_API_KEY: process.env.NVIDIA_API_KEY };
if(process.env.NIM_OUTPUT_DIR)env.saveCode=await (await import('./local-output.mjs')).localOutput(process.env.NIM_OUTPUT_DIR);
const persistence = process.argv.includes('--evaluation') && process.argv.includes('--history')
  ? await import('./evaluation/history.mjs') : null;
const evaluation = process.argv.includes('--evaluation')
  ? (await import('./evaluation/engine.mjs')).createEvaluation(createNvidiaClient(env), Date.now,
      persistence?.history(persistence.location))
  : null;
let running;
async function write(line) {
  if (!process.stdout.write(line + '\n')) await once(process.stdout, 'drain');
}
async function dispatch(line, signal) {
  if (!line.length) return;
  try {
    const req = new Request('https://localhost.invalid/mcp', { method: 'POST', body: line, signal });
    const res = await handleMcp(req, env, fetch, evaluation);
    if (res.status !== 202) await write(await res.text());
  } catch {
    await write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal error' } }));
  }
}
// Keep reading cancellation notifications while a confirmed batch runs.
async function onLine(line) {
  if (!evaluation) return dispatch(line);
  let rpc;
  try { rpc = JSON.parse(line.toString()); } catch { return dispatch(line); }
  if (rpc?.jsonrpc === '2.0' && rpc.method === 'notifications/cancelled' &&
      rpc.id === undefined && running && rpc.params?.requestId === running.id) {
    running.controller.abort();
    return;
  }
  if (rpc?.method === 'tools/call' && (['ask_auto','route_model','orchestrate_agents','delegate_code'].includes(rpc.params?.name) ||
      (rpc.params?.name === 'evaluate_models' && rpc.params.arguments?.action === 'execute'))) {
    if (running) return write(JSON.stringify({jsonrpc:'2.0',id:rpc.id,
      error:{code:-32000,message:'BUSY'}}));
    const controller = new AbortController();
    const done = dispatch(line, controller.signal).finally(() => { running = undefined; });
    running = { id: rpc.id, controller, done };
    return;
  }
  return dispatch(line);
}
let pending = [], size = 0;
for await (const chunk of process.stdin) {
  let start = 0;
  while (start < chunk.length) {
    const end = chunk.indexOf(10, start);
    const part = chunk.subarray(start, end < 0 ? chunk.length : end);
    size += part.length;
    if (size <= maxBytes) pending.push(part);
    if (end < 0) break;
    if (size > maxBytes) {
      await write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Oversized JSON' } }));
    } else {
      await onLine(Buffer.concat(pending));
    }
    start = end + 1;
    pending = [];
    size = 0;
  }
}
if (size && size <= maxBytes) await onLine(Buffer.concat(pending));
await running?.done;
