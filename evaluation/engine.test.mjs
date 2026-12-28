import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createEvaluation } from './engine.mjs';
import { grade } from './scoring.mjs';
import { handleMcp, createNvidiaClient, REGISTRY } from '../nvidia.mjs';

const suite = JSON.parse(readFileSync(new URL('./pt-BR.json', import.meta.url)));
const models = Object.keys(REGISTRY).slice(0, 2);
const args = { models, cases: ['J01', 'J02', 'J03'] };
const confirm = p => ({ action: 'execute', plan_id: p.plan_id, max_generations: p.generations,
  max_output_tokens: p.output_token_limit, confirm: true });
const answer = t => typeof t.expected === 'string' ? t.expected : JSON.stringify(t.expected);
function fixture(reply, clock, available = models) {
  const sent = [];
  async function mock(url, options) {
    if (url.endsWith('/models')) return Response.json({ data: available.map(id => ({ id })) });
    const body = JSON.parse(options.body);
    sent.push(body);
    const t = suite.cases.find(c => c.prompt === body.messages[0].content);
    const custom = reply?.(body, t, sent.length);
    if (custom instanceof Response) return custom;
    return Response.json({ choices: [{ message: { content: custom?.text ?? answer(t) },
      finish_reason: custom?.end ?? 'stop' }], usage: custom?.usage });
  }
  const engine = createEvaluation(createNvidiaClient({ NVIDIA_API_KEY: 'fixture-key' }, mock), clock);
  const call = (a, signal) => engine.execute('evaluate_models', a, signal);
  const run = async (a = args, signal) => call(confirm((await call(a)).plan), signal);
  const pick = r => engine.execute('recommend_model', { report_id: r.report_id });
  return { sent, call, run, pick, engine };
}

for (const c of suite.cases) test(c.id + ' strict validation', () => {
  assert.equal(grade(c, ' '+answer(c)+'\n').status, 'correct');
  assert.notEqual(grade(c, 'incorrect').status, 'correct');
  if (c.validator === 'json_exact') {
    const obj = Object.fromEntries(Object.entries(c.expected).reverse());
    assert.equal(grade(c, JSON.stringify(obj)).status, 'correct');
    assert.equal(grade(c, JSON.stringify({...obj, extra: true})).status, 'wrong');
    const k = Object.keys(obj)[0];
    assert.equal(grade(c, JSON.stringify({...obj, [k]: false})).fields[k], false);
    assert.equal(grade(c, '{"'+k+'":null,'+answer(c).slice(1)).status, 'invalid_format');
  }
});

test('preview is local, bounded, does not include answers', async () => {
  const f = fixture();
  const preview = await f.call(args);
  assert.equal(preview.plan.generations, 6);
  assert.equal(preview.plan.output_token_limit, 768);
  assert.doesNotMatch(JSON.stringify(preview), /expected/);
  for (const change of [{models:[models[0],models[0]]},{models:['x','y']},
    {cases:['J01','J01']},{cases:['unknown']},{cases:[]},{max_tokens:513},{expected:'x'}]) {
    assert.equal((await f.call({...args,...change})).error.code,'INVALID_ARGUMENT');
  }
  assert.equal(f.sent.length, 0);
});

test('reject altered, expired, reused and unconfirmed plans', async () => {
  let now = 0;
  const f = fixture(null, () => now);
  for (const change of [{confirm:false},{max_generations:5},{max_output_tokens:700},{cases:['J04']}]) {
    const request = confirm((await f.call(args)).plan);
    assert.equal((await f.call({...request,...change})).error.code, 'CONFIRMATION_MISMATCH');
    assert.equal((await f.call(request)).error.code, 'INVALID_PLAN');
  }
  const req = confirm((await f.call(args)).plan);
  now += 300000;
  assert.equal((await f.call(req)).error.code, 'INVALID_PLAN');
  assert.equal(f.sent.length, 0);
});

test('local ranking, privacy, reported token coverage and single use', async () => {
  const f = fixture((b,t,i) => i === 2 ? {text:'{"private":"do-not-log"}'} : {usage:{total_tokens:30}});
  const req = confirm((await f.call(args)).plan);
  const report = await f.call(req);
  const pick = await f.pick(report);
  assert.equal(pick.model,models[0]);
  assert.deepEqual(pick.summary.map(s=>s.correct),[3,2]);
  assert.equal(pick.summary[1].reported_tokens,60);
  assert.equal(pick.summary[1].token_samples,2);
  assert.equal(f.sent.length,6);
  for (const [i,b] of f.sent.entries()) {
    assert.deepEqual(b.messages,[{role:'user',content:suite.cases[Math.floor(i/2)].prompt}]);
    assert.equal(b.max_tokens,128);
  }
  assert.doesNotMatch(JSON.stringify(report),/fixture-key|do-not-log|Recibo fictício|expected/);
  assert.equal((await f.call(req)).error.code,'INVALID_PLAN');
  assert.equal((await fixture().pick(report)).error.code,'REPORT_NOT_FOUND');
});
test('tie and small sample have no winner', async () => {
  const f = fixture();
  const report = await f.run();
  assert.equal((await f.pick(report)).reason,'tie');
  assert.equal(report.summary[0].reported_tokens,null);
  assert.equal((await f.pick(await f.run({...args,cases:['C01']}))).reason,'too_few_cases');
});
test('truncated correct text cannot win', async () => {
  const f = fixture((b,t,i)=>i===1?{end:'length'}:undefined);
  const report = await f.run();
  assert.equal(report.rows[0].status,'truncated');
  assert.equal((await f.pick(report)).reason,'incomplete_pairs');
});
for (const status of [401,403,429,500]) test('stop on '+status, async () => {
  const f = fixture(()=>new Response('redacted',{status}));
  const report = await f.run();
  assert.equal(f.sent.length,1);
  assert.equal(report.rows.filter(r=>r.status==='skipped').length,5);
  assert.equal((await f.pick(report)).model,null);
});
test('missing model blocks the entire batch', async () => {
  const f = fixture(null,undefined,models.slice(0,1));
  assert.equal((await f.run()).stopped,'MODEL_NOT_LISTED');
  assert.equal(f.sent.length,0);
});
test('cancellation skips remaining requests', async () => {
  const ctl = new AbortController();
  const f = fixture(()=>ctl.abort());
  const report = await f.run(args,ctl.signal);
  assert.equal(report.stopped,'CANCELLED');
  assert.equal(f.sent.length,1);
});
test('MCP preview exposed only to opted-in client', async () => {
  const rpc = {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'evaluate_models',arguments:args}};
  const invoke = async engine => (await (await handleMcp(new Request('https://localhost/mcp',
    {method:'POST',body:JSON.stringify(rpc)}),{},fetch,engine)).json()).result;
  assert.equal((await invoke(null)).isError,true);
  assert.equal(JSON.parse((await invoke(fixture().engine)).content[0].text).preview,true);
});
test('stdio discovers twelve tools in alpha mode', () => {
  const result = spawnSync(process.execPath,['server.mjs','--evaluation'],{encoding:'utf8',
    input:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n',env:{}});
  assert.equal(JSON.parse(result.stdout).result.tools.length,12);
});

test('one catalog per batch, at most nine generations, no mixed tasks', async () => {
  let catalogs = 0, calls = 0;
  const three = Object.keys(REGISTRY).slice(0,3);
  const engine = createEvaluation(createNvidiaClient({NVIDIA_API_KEY:'mock'},async url => {
    if (url.endsWith('/models')) {
      catalogs++;
      return Response.json({data:three.map(id=>({id}))});
    }
    calls++;
    return Response.json({choices:[{message:{content:'0'},finish_reason:'stop'}]});
  }));
  const call = a => engine.execute('evaluate_models',a);
  assert.equal((await call({models,cases:['J01','C01']})).error.code,'MIXED_TASKS');
  for (let i=0;i<2;i++) {
    const {plan} = await call({models:three,cases:['C01','C02','C03']});
    assert.equal(catalogs,i);
    await call(confirm(plan));
    assert.equal(calls,9*(i+1));
    assert.equal(catalogs,i+1);
  }
});

test('in-flight cancellation reaches fetch and blocks new work', async () => {
  const ctl = new AbortController();
  let calls = 0;
  const engine = createEvaluation(createNvidiaClient({NVIDIA_API_KEY:'mock'},async (url,opts) => {
    if (url.endsWith('/models')) return Response.json({data:models.map(id=>({id}))});
    calls++;
    ctl.abort();
    opts.signal.throwIfAborted();
  }));
  const call = a => engine.execute('evaluate_models',a,ctl.signal);
  const result = await call(confirm((await call(args)).plan));
  assert.equal(result.stopped,'CANCELLED');
  assert.equal(calls,1);
});

test('only one evaluation can run, with no replay after completion', async () => {
  const f = fixture();
  const req = confirm((await f.call(args)).plan);
  const first = f.call(req);
  assert.equal((await f.call(req)).error.code,'BUSY');
  await first;
  assert.equal((await f.call(req)).error.code,'INVALID_PLAN');
});

test('MCP lifecycle: preview, confirm, execute, recommend with no live service', async () => {
  const f = fixture((b,t,i) => i === 1 ? {text:'invalid'} : undefined);
  const invoke = async (name, args) => {
    const rpc = {jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}};
    const request = new Request('https://localhost/mcp',{method:'POST',body:JSON.stringify(rpc)});
    const {result} = await (await handleMcp(request,{},fetch,f.engine)).json();
    assert.equal(result.isError,false);
    return JSON.parse(result.content[0].text);
  };
  const {plan} = await invoke('evaluate_models',args);
  const {report_id} = await invoke('evaluate_models',confirm(plan));
  const decision = await invoke('recommend_model',{report_id});
  assert.equal(decision.model,models[1]);
  assert.equal(f.sent.length,6);
});

test('Alpha 2: preview validates per-model timeouts and concurrency', async () => {
  const f = fixture();
  for (const extra of [{timeouts_ms:{other:5000}}, {timeouts_ms:{[models[0]]:999}},
    {timeouts_ms:{[models[0]]:180001}}, {timeouts_ms:[]}, {concurrency:0}, {concurrency:3}]) {
    assert.equal((await f.call({...args,...extra})).error.code,'INVALID_ARGUMENT');
  }
  const {plan} = await f.call({...args,timeouts_ms:{[models[0]]:90000}});
  assert.equal(plan.timeouts_ms[models[1]],60000);
  assert.equal(plan.concurrency,1);
  assert.equal((await f.call({...confirm(plan),concurrency:2})).error.code,'CONFIRMATION_MISMATCH');
  assert.equal(f.sent.length,0);
});

test('Alpha 2: two consecutive timeouts isolate one model, never skip its peer', async () => {
  let active = 0, peak = 0;
  const engine = createEvaluation(createNvidiaClient({NVIDIA_API_KEY:'mock'},async (url, opts) => {
    if (url.endsWith('/models')) return Response.json({data:models.map(id=>({id}))});
    const request = JSON.parse(opts.body);
    peak = Math.max(peak,++active);
    try {
      if (request.model === models[0]) {
        return await new Promise((resolve,reject) => opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
      }
      const c = suite.cases.find(c=>c.prompt === request.messages[0].content);
      return Response.json({choices:[{message:{content:answer(c)},finish_reason:'stop'}]});
    } finally { active--; }
  }));
  const call = a => engine.execute('evaluate_models',a);
  const {plan} = await call({...args,concurrency:2,timeouts_ms:{[models[0]]:1000}});
  const r = await call(confirm(plan));
  assert.equal(peak,2);
  assert.equal(r.stopped,null);
  assert.equal(r.partial,true);
  assert.equal(r.rows[4].code,'TIMEOUT_LIMIT');
  assert.equal(r.summary[0].timeouts,2);
  assert.equal(r.summary[0].attempted,2);
  assert.equal(r.summary[0].availability,0);
  assert.equal(r.summary[0].accuracy,null);
  assert.equal(r.summary[1].correct,3);
  assert.equal(r.summary[1].availability,1);
  assert.equal((await engine.execute('recommend_model',{report_id:r.report_id})).model,null);
});

test('Alpha 2: global errors stop scheduling after the in-flight wave', async () => {
  const f = fixture((b,t,i)=>i===1 ? new Response('',{status:429}):undefined);
  const r = await f.run({...args,concurrency:2});
  assert.equal(r.stopped,'RATE_LIMITED');
  assert.equal(f.sent.length,2);
  assert.equal(r.summary[1].correct,1);
  assert.equal(r.summary[1].skipped,2);
});
test('Alpha 2: incomplete outputs count for availability only',async () => {
  const f = fixture((b,t,i)=>i===1 ? {end:'length'} : i===3 ? {text:'bad'} : undefined);
  const [s] = (await f.run()).summary;
  assert.equal(s.availability,1);
  assert.equal(s.coverage,2/3);
  assert.equal(s.accuracy,0.5);
  assert.equal(s.truncated,1);
});

test('Alpha 2: diagnosis distinguishes catalog visibility from inference', async () => {
  const f = fixture(null,undefined,[models[1]]);
  const check = await f.call({action:'diagnose',models});
  assert.equal(check.inference_verified,false);
  assert.deepEqual(check.models.map(m=>m.listed),[false,true]);
  assert.equal(f.sent.length,0);
});
test('Alpha 2: separate rank views exclude unobserved accuracy', async () => {
  const f = fixture((b,t,i)=>i%2 ? {end:'length'} : undefined);
  const r = await f.run();
  const decision = await f.pick(r);
  assert.equal(decision.by_accuracy.length,1);
  assert.equal(decision.by_availability.length,2);
  assert.equal(decision.model,null);
  const check = await f.call({action:'diagnose',models});
  assert.equal(check.models[0].last_batch.truncated,3);
  assert.equal(f.sent.length,6);
});
for (const status of [404,422]) test('Alpha 2: isolate model HTTP '+status,async () => {
  const f = fixture((b,t,i)=>i===1?new Response('',{status}):undefined);
  const r = await f.run();
  assert.equal(r.stopped,null);
  assert.equal(r.summary[0].attempted,1);
  assert.equal(r.summary[1].correct,3);
  assert.equal(f.sent.length,4);
  assert.equal((await f.pick(r)).model,null);
});

test('Alpha 2: three models never run more than two calls at once',async () => {
  const three = Object.keys(REGISTRY).slice(0,3);
  let active = 0, peak = 0, count = 0;
  const f = createEvaluation(createNvidiaClient({NVIDIA_API_KEY:'mock'},async url => {
    if (url.endsWith('/models')) return Response.json({data:three.map(id=>({id}))});
    peak = Math.max(peak, ++active);
    count++;
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return Response.json({choices:[{message:{content:'{}'},finish_reason:'stop'}]});
  }));
  const call = a => f.execute('evaluate_models',a);
  const p = await call({...args,models:three,concurrency:2});
  const r = await call(confirm(p.plan));
  assert.equal(peak,2);
  assert.equal(count,9);
  assert.deepEqual(r.rows.map(x=>x.model),[...three,...three,...three]);
});
test('Alpha 2: a completed request resets the timeout streak',async () => {
  let count = 0;
  const batch = {execute:async (name, params) => {
    if (name === 'select_model') return {ok:true,candidates:models};
    if (params.model === models[0] && ++count===1) return {ok:false,error:{code:'TIMEOUT'}};
    return {response_complete:true,content:'{}'};
  }};
  const f = createEvaluation({forBatch:()=>batch});
  const call = a => f.execute('evaluate_models',a);
  const r = await call(confirm((await call(args)).plan));
  assert.equal(r.summary[0].complete,2);
  assert.equal(r.summary[0].attempted,3);
  assert.equal(r.summary[0].availability,2/3);
  assert.equal(r.summary[0].accuracy,0);
  assert.equal(r.summary[1].complete,3);
});
