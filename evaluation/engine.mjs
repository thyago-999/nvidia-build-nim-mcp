import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { REGISTRY } from '../nvidia.mjs';
import { grade, summarize, recommend } from './scoring.mjs';

const suite = JSON.parse(readFileSync(new URL('./pt-BR.json', import.meta.url), 'utf8'));
const cases = new Map(suite.cases.map(c => [c.id, c]));
const object = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const list = (values, minItems) => ({ type: 'array', items: { type: 'string', enum: values },
  minItems, maxItems: 3, uniqueItems: true });
const id = { type: 'string', maxLength: 36 };
const budget = { type: 'integer', minimum: 2, maximum: 9 };
export const tools = [
  { name: 'evaluate_models',
    description: 'Preview one PT-BR task per batch (J: receipts, C: cents, L: accounting). No inference on preview. Only after user approval, execute the exact plan once with its ID and both caps. Live runs use NVIDIA quota.',
    inputSchema: object({
      action: { type: 'string', enum: ['preview','execute'], default: 'preview' },
      models: list(Object.keys(REGISTRY), 2), cases: list([...cases.keys()], 1),
      max_tokens: { type: 'integer', minimum: 1, maximum: 512, default: 128 },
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
  for (const case_id of plan.cases) {
    const test = cases.get(case_id);
    for (const model of plan.models) {
      const row = { case_id, model };
      rows.push(row);
      if (signal?.aborted) stopped = 'CANCELLED';
      if (stopped) {
        Object.assign(row, { status: 'skipped', code: stopped });
        continue;
      }
      const response = await client.execute('query_model', {
        model, prompt: test.prompt, temperature: 0, max_tokens: plan.max_tokens
      });
      row.elapsed_ms = response.elapsed_ms ?? null;
      row.usage = response.usage ?? null;
      if (response.response_complete) Object.assign(row, grade(test, response.content));
      else if (response.inference_verified !== undefined) {
        row.status = response.truncated ? 'truncated' : 'incomplete';
      } else {
        stopped = response.error?.code ?? 'UPSTREAM_ERROR';
        Object.assign(row, { status: 'error', code: stopped });
      }
    }
  }
  const summary = summarize(plan, rows);
  return { ok: true, report_id: randomUUID(), schema_version: 1, plan, rows, summary,
    partial: summary.some(r => r.complete !== r.planned), stopped };
}

// One instance per local stdio process. No shared hosted state or disk history.
export function createEvaluation(client, now = Date.now) {
  let pending, last, busy = false;
  async function execute(name, a, signal) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return error('INVALID_ARGUMENT');
    if (name === 'recommend_model') {
      if (!only(a, ['report_id']) || !last || a.report_id !== last.report_id) return error('REPORT_NOT_FOUND');
      return { ok: true, ...recommend(last) };
    }
    if (name !== 'evaluate_models') return error('UNKNOWN_TOOL');
    if (busy) return error('BUSY');
    if (a.action === 'execute') {
      if (!pending || pending.plan_id !== a.plan_id || now() >= pending.expires_at_ms) return error('INVALID_PLAN');
      const plan = pending;
      pending = undefined;
      if (!only(a, ['action','plan_id','confirm','max_generations','max_output_tokens']) ||
          a.confirm !== true || a.max_generations !== plan.generations ||
          a.max_output_tokens !== plan.output_token_limit) return error('CONFIRMATION_MISMATCH');
      busy = true;
      try {
        last = await run(client.forBatch(signal), plan, signal);
        return structuredClone(last);
      } finally { busy = false; }
    }
    const { action = 'preview', models, cases: ids, max_tokens = 128 } = a;
    pending = undefined;
    if (action !== 'preview' || !only(a, ['action','models','cases','max_tokens']) ||
        !validList(models, 2, m => typeof m === 'string' && Object.hasOwn(REGISTRY, m)) ||
        !validList(ids, 1, c => cases.has(c)) ||
        !Number.isInteger(max_tokens) || max_tokens < 1 || max_tokens > 512) return error('INVALID_ARGUMENT');
    if (new Set(ids.map(c => cases.get(c).validator)).size > 1) return error('MIXED_TASKS');
    const generations = models.length * ids.length;
    const issued = now();
    pending = { plan_id: randomUUID(), created_at: new Date(issued).toISOString(), expires_at_ms: issued + 300000,
      suite: suite.locale, version: suite.version, models: [...models], cases: [...ids], max_tokens,
      temperature: 0, generations, output_token_limit: generations * max_tokens,
      reasoning_budget_by_model: models.map(m => REGISTRY[m].reasoningBudget ? 0 : null) };
    return { ok: true, preview: true, plan: structuredClone(pending),
      prompts: ids.map(c => cases.get(c).prompt), catalog_verified: false,
      note: 'Output cap excludes inputs. Catalog and live access checked only at execution.' };
  }
  return { tools, execute };
}
