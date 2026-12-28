import { agentTool, createAgents } from './agents.mjs';
import { catalogTool, createCatalog } from '../catalog/index.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { REGISTRY } from '../nvidia.mjs';
import { grade, summarize, recommend } from './scoring.mjs';

import { general } from './general.mjs';
import { route, routingTools } from './router.mjs';
import { history } from './history.mjs';
const suite = JSON.parse(readFileSync(new URL('./pt-BR.json', import.meta.url), 'utf8'));
const cases = new Map([...general,...suite.cases].map(c => [c.id, c]));
const object = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const list = (values, minItems) => ({ type: 'array', items: { type: 'string', enum: values },
  minItems, maxItems: 3, uniqueItems: true });
const id = { type: 'string', maxLength: 36 };
const budget = { type: 'integer', minimum: 2, maximum: 9 };
export const tools = [agentTool,catalogTool,...routingTools,
  { name: 'evaluate_models',
    description: 'Use diagnose for catalog only. Preview one PT-BR task per batch (coding, reasoning, creative, translation, documents, knowledge, instructions, summary, vision; append 1-3 to task name). No inference on preview. Only after user approval, execute the exact plan once with its ID and both caps. Live runs use NVIDIA quota.',
    inputSchema: object({
      action: { type: 'string', enum: ['preview','execute','diagnose'], default: 'preview' },
      models: list(Object.keys(REGISTRY), 2), cases: list([...cases.keys()], 1),
      max_tokens: { type: 'integer', minimum: 1, maximum: 512, default: 128 },
      concurrency: { type: 'integer', minimum: 1, maximum: 2, default: 1 },
      timeouts_ms: { type: 'object', maxProperties: 3, propertyNames: { enum: Object.keys(REGISTRY) },
        additionalProperties: { type: 'integer', minimum: 1000, maximum: 180000 } },
      plan_id: id, confirm: { type: 'boolean' }, max_generations: budget,
      max_output_tokens: { type: 'integer', minimum: 2, maximum: 4608 }
    }, []) },
  { name: 'recommend_model', description: 'Explain the latest local evaluation by report_id. No network. No winner on ties, incomplete or small samples.',
    inputSchema: object({ report_id: id }, ['report_id']) }
];

const error = code => ({ ok: false, error: { code } });
const validList = (items, min, accepts) => Array.isArray(items) && items.length >= min &&
  items.length <= 3 && new Set(items).size === items.length && items.every(accepts);
const only = (args, keys) => Object.keys(args).every(k => keys.includes(k));

async function run(client, plan, signal) {
  const rows = [];
  let stopped = signal?.aborted ? 'CANCELLED' : null;
  if (!stopped) {
    const check = await client.execute('select_model', { preferred_models: plan.models });
    if (!check.ok) stopped = check.error.code;
    else if (check.candidates.length !== plan.models.length) stopped = 'MODEL_NOT_LISTED';
  }
  const failures = new Map();
  const blocked = new Map();
  async function attempt(row) {
    const { model, case_id } = row;
    const start = performance.now();
    const response = await client.execute('query_model', {
      model, images: cases.get(case_id).images, prompt: cases.get(case_id).prompt, temperature: 0, max_tokens: plan.max_tokens
    });
    row.elapsed_ms = response.elapsed_ms ?? Math.round(performance.now() - start);
    row.usage = response.usage ?? null;
    if (response.response_complete) {
      Object.assign(row, grade(cases.get(case_id), response.content));
    } else if (response.inference_verified !== undefined) {
      row.status = response.truncated ? 'truncated' : 'incomplete';
    } else {
      const code = response.error?.code ?? 'UPSTREAM_ERROR';
      Object.assign(row, { status: 'error', code });
      if (code === 'MODEL_OR_ENDPOINT_UNAVAILABLE' || code === 'MODEL_VALIDATION_FAILED') {
        blocked.set(model, code);
        return;
      }
      if (code === 'TIMEOUT') {
        failures.set(model, (failures.get(model) ?? 0) + 1);
        return;
      }
      stopped ??= code;
    }
    failures.delete(model);
  }
  // Bounded waves preserve ordering. Never schedule another wave after a global error.
  for (const case_id of plan.cases) {
    for (let i = 0; i < plan.models.length; i += plan.concurrency) {
      const wave = plan.models.slice(i, i + plan.concurrency).map(model => ({ case_id, model }));
      rows.push(...wave);
      if (signal?.aborted) stopped = 'CANCELLED';
      await Promise.all(wave.map(row => {
        const code = stopped || blocked.get(row.model) || (failures.get(row.model) >= 2 && 'TIMEOUT_LIMIT');
        if (code) Object.assign(row, { status: 'skipped', code });
        else return attempt(row);
      }));
    }
  }
  const summary = summarize(plan, rows);
  return { ok: true, report_id: randomUUID(), schema_version: 2, plan, rows, summary,
    partial: summary.some(r => r.complete !== r.planned), stopped };
}

// One instance per local stdio process. Persistence requires explicit CLI opt-in.
export function createEvaluation(client, now = Date.now, store = history()) {
  const search = createCatalog();
  const agents = createAgents(client,store,now,search);
  let pending, last, busy = false;
  async function execute(name, a, signal) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return error('INVALID_ARGUMENT');
    if (name === 'recommend_model') {
      if (!only(a, ['report_id']) || !last || a.report_id !== last.report_id) return error('REPORT_NOT_FOUND');
      return { ok: true, ...recommend(last) };
    }
    if (name === agentTool.name) return agents(a,signal);
    if (name === catalogTool.name) return search(a);
    if (routingTools.some(t=>t.name===name)) return route(client,store,name,a,signal);
    if (name !== 'evaluate_models') return error('UNKNOWN_TOOL');
    if (busy) return error('BUSY');
    if (a.action === 'diagnose') {
      if (!only(a, ['action','models']) ||
          !validList(a.models, 2, m => typeof m === 'string' && Object.hasOwn(REGISTRY,m))) {
        return error('INVALID_ARGUMENT');
      }
      const check = await client.execute('select_model', { preferred_models: a.models });
      if (!check.ok && check.error.code !== 'NO_VERIFIED_CANDIDATE') return error(check.error.code);
      return { ok: true, checked_at: new Date(now()).toISOString(), inference_verified: false,
        models: a.models.map(model => ({ model, listed: check.candidates?.includes(model) ?? false,
          documentation: REGISTRY[model].source,
          last_batch: last?.summary.find(row => row.model === model) ?? null })) };
    }
    if (a.action === 'execute') {
      if (!pending || pending.plan_id !== a.plan_id || now() >= pending.expires_at_ms) return error('INVALID_PLAN');
      const plan = pending;
      pending = undefined;
      if (!only(a, ['action','plan_id','confirm','max_generations','max_output_tokens']) ||
          a.confirm !== true || a.max_generations !== plan.generations ||
          a.max_output_tokens !== plan.output_token_limit) return error('CONFIRMATION_MISMATCH');
      busy = true;
      try {
        last = await run(client.forBatch(signal, plan.timeouts_ms), plan, signal);
        store.record(plan.task,last.summary,now());
        if (store.list().warning) last.history_warning = store.list().warning;
        return structuredClone(last);
      } finally { busy = false; }
    }
    const { action = 'preview', models, cases: ids, max_tokens = 128, concurrency = 1, timeouts_ms = {} } = a;
    pending = undefined;
    if (action !== 'preview' || !only(a, ['action','models','cases','max_tokens','concurrency','timeouts_ms']) ||
        !validList(models, 2, m => typeof m === 'string' && Object.hasOwn(REGISTRY, m)) ||
        !validList(ids, 1, c => cases.has(c)) ||
        ![1,2].includes(concurrency) || !timeouts_ms || typeof timeouts_ms !== 'object' ||
        Array.isArray(timeouts_ms) || Object.entries(timeouts_ms).some(([m, ms]) =>
          !models.includes(m) || !Number.isInteger(ms) || ms < 1000 || ms > 180000) ||
        !Number.isInteger(max_tokens) || max_tokens < 1 || max_tokens > 512) return error('INVALID_ARGUMENT');
    if (new Set(ids.map(c => cases.get(c).task ?? cases.get(c).validator)).size > 1) return error('MIXED_TASKS');
    const task = cases.get(ids[0]).task;
    if (task==='vision' && models.some(m=>!REGISTRY[m].images)) return error('IMAGE_NOT_SUPPORTED');
    const generations = models.length * ids.length;
    const issued = now();
    pending = { plan_id: randomUUID(), created_at: new Date(issued).toISOString(), expires_at_ms: issued + 300000,
      suite: suite.locale, version: task ? "general-1" : suite.version, ...(task ? {task} : {}), models: [...models], cases: [...ids], max_tokens,
      concurrency, timeouts_ms: Object.fromEntries(models.map(m => [m, timeouts_ms[m] ?? 60000])),
      thinking_disabled: models.filter(m => REGISTRY[m].thinkingSwitch),
      temperature: 0, generations, output_token_limit: generations * max_tokens,
      reasoning_budget_by_model: models.map(m => REGISTRY[m].reasoningBudget ? 0 : null) };
    return { ok: true, preview: true, plan: structuredClone(pending),
      ...(task==="vision" ? {images:ids.map(c=>cases.get(c).images)} : {}),
      prompts: ids.map(c => cases.get(c).prompt), catalog_verified: false,
      note: 'Output cap excludes inputs. Catalog and live access checked only at execution.' };
  }
  return { tools, execute };
}
