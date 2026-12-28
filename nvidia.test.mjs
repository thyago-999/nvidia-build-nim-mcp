import test from 'node:test';
import assert from 'node:assert/strict';
import { createNvidiaClient, handleMcp, BASE_URL, REGISTRY } from './nvidia.mjs';
const ids = Object.keys(REGISTRY);
const catalog = { data: [...ids.map(id => ({ id })), { id: 'unknown/embedding' }] };
const completion = { choices: [{ message: { content: 'resposta' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } };
function mock(handler = () => Response.json(completion)) {
  const calls = [];
  const fetcher = async (url, options) => { calls.push({ url, options }); return url.endsWith('/models') ? Response.json(catalog) : handler(url, options); };
  return { calls, client: createNvidiaClient({ NVIDIA_API_KEY: 'test-only-key' }, fetcher), fetcher };
}
test('catalog pagination and unknown capabilities', async () => {
  const { client } = mock(); const r = await client.execute('list_models', { limit: 2 });
  assert.equal(r.total, catalog.data.length); assert.equal(r.next_offset, 2); assert.equal(r.models.length, 2);
  const u = await client.execute('list_models', { query: 'embedding' });
  assert.equal(u.models[0].chat_documented, false); assert.equal(u.models[0].context_window, null);
});
test('public catalog does not prove authentication', async () => {
  const c = createNvidiaClient({}, async () => Response.json(catalog));
  const r = await c.execute('test_connection'); assert.equal(r.configured, false); assert.equal(r.authentication_verified, false);
  const q = await c.execute('query_model', { model: ids[0], prompt: 'Oi' }); assert.equal(q.error.code, 'NOT_CONFIGURED');
});
test('manual inference pins host, rejects redirects and uses bounded default', async () => {
  const { client, calls } = mock(); const r = await client.execute('query_model', { model: ids[0], prompt: 'Oi' });
  assert.equal(r.content, 'resposta'); assert.equal(r.usage.total_tokens, 7); assert.equal(r.cost, null);
  assert.ok(calls.every(c => c.url.startsWith(BASE_URL + '/')));
  assert.equal(calls[1].options.redirect, 'manual');
  const body = JSON.parse(calls[1].options.body); assert.equal(body.max_tokens, 1024); assert.equal(body.stream, false);
  assert.equal(JSON.stringify(body).includes('test-only-key'), false);
});
test('unknown, injected and oversized parameters fail before network', async () => {
  const { client, calls } = mock();
  for (const args of [{ model: ids[0], prompt: 'Oi', api_key: 'bad' }, { model: 'https://evil.test', prompt: 'Oi' }, { model: ids[0], prompt: 'x'.repeat(24001) }, { model: ids[0], prompt: 'Oi', max_tokens: Number.MAX_SAFE_INTEGER+1 }]) assert.equal((await client.execute('query_model', args)).ok, false);
  assert.equal(calls.length, 0);
});
test('image compatibility and no arbitrary external image URLs', async () => {
  const { client, calls } = mock();
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=';
  const blocked = await client.execute('query_model', { model: ids[0], prompt: 'Descreva', images: [png] }); assert.equal(blocked.error.code, 'IMAGE_NOT_SUPPORTED');
  const ok = await client.execute('query_model', { model: ids[1], prompt: 'Descreva', images: [png] }); assert.equal(ok.ok, true);
  const external = await client.execute('query_model', { model: ids[1], prompt: 'Descreva', images: ['https://example.com/a.png'] }); assert.equal(external.error.code, 'INVALID_IMAGE');
  const wrong = await client.execute('query_model', { model: ids[1], prompt: 'Descreva', images: ['data:image/png;base64,YWJjZA=='] }); assert.equal(wrong.error.code, 'INVALID_IMAGE');
  assert.equal(calls.filter(c => c.url.endsWith('/chat/completions')).length, 1);
});
test('selection uses only live and documented compatible candidates', async () => {
  const { client, calls } = mock(); const r = await client.execute('select_model', { with_images: true });
  assert.equal(r.selected_model, ids[1]); assert.equal(r.inference_verified, false); assert.equal(calls.length, 1);
  const no = await client.execute('select_model', { preferred_models: ['unknown/embedding'] }); assert.equal(no.error.code, 'NO_VERIFIED_CANDIDATE');
});
test('comparison aborts on rate limit and reports retry-after without retry', async () => {
  const { client, calls } = mock(() => new Response('secret test-only-key', { status: 429, headers: { 'retry-after': '20' } }));
  const r = await client.execute('compare_models', { models: ids.slice(0, 3), prompt: 'Oi' });
  assert.equal(r.results[0].error.code, 'RATE_LIMITED'); assert.equal(r.results[0].error.retry_after_seconds, 20);
  assert.equal(r.results[1].error.code, 'SKIPPED'); assert.equal(calls.length, 2); assert.equal(JSON.stringify(r).includes('test-only-key'), false);
});
test('comparison preserves partial success and identical prompts', async () => {
  const { client, calls } = mock((url, options) => JSON.parse(options.body).model === ids[1] ? new Response('', { status: 422 }) : Response.json(completion));
  const r = await client.execute('compare_models', { models: ids.slice(0, 3), prompt: 'Mesmo pedido', max_tokens: 64 });
  assert.equal(r.ok, true); assert.equal(r.partial, true); assert.equal(r.results[2].ok, true);
  for (const c of calls.slice(1)) { const b = JSON.parse(c.options.body); assert.equal(b.messages[0].content, 'Mesmo pedido'); assert.equal(b.max_tokens, 64); }
});
test('errors are sanitized and no retries on 401, 403, 404, 500, 202, network errors', async () => {
  for (const status of [401, 403, 404, 500, 202]) {
    const { client, calls } = mock(() => new Response('secret test-only-key', { status }));
    const r = await client.execute('query_model', { model: ids[0], prompt: 'Oi' }); assert.equal(r.ok, false); assert.equal(r.error.http_status, status); assert.equal(calls.length, 2); assert.equal(JSON.stringify(r).includes('test-only-key'), false);
  }
  const { client } = mock(() => { throw new Error('test-only-key'); });
  const r = await client.execute('query_model', { model: ids[0], prompt: 'Oi' }); assert.equal(r.error.code, 'NETWORK_ERROR');
});
test('no invented token usage; malformed responses rejected', async () => {
  const { client } = mock(() => Response.json({ choices: completion.choices }));
  assert.equal((await client.execute('query_model', { model: ids[0], prompt: 'Oi' })).usage, null);
  const malformed = mock(() => new Response('<html>bad</html>')).client;
  assert.equal((await malformed.execute('query_model', { model: ids[0], prompt: 'Oi' })).error.code, 'INVALID_UPSTREAM_RESPONSE');
});
test('connection probe explicitly tests inference', async () => {
  const { client, calls } = mock(); const r = await client.execute('test_connection', { probe: true, model: ids[0] });
  assert.equal(r.authentication_verified, true); assert.equal(r.inference_verified, true); assert.equal(JSON.parse(calls[1].options.body).max_tokens, 128);
  assert.equal(JSON.parse(calls[1].options.body).reasoning_budget, 0);
});
test('probe selects a documented model and excludes arbitrary catalog entries', async () => {
  const { client, calls } = mock();
  const r = await client.execute('test_connection', { probe: true });
  assert.equal(r.ok, true); assert.equal(r.probe.model, ids[0]);
  const bad = await client.execute('test_connection', { probe: true, model: 'unknown/embedding' });
  assert.equal(bad.error.code, 'NO_VERIFIED_CANDIDATE');
  assert.equal(calls.filter(c => c.url.endsWith('/chat/completions')).length, 1);
});
test('empty and truncated responses cannot validate a generation probe', async () => {
  for (const content of [null, '', '   ', 'frase cortada']) {
    const { client, calls } = mock(() => Response.json({ choices: [{ message: { content }, finish_reason: 'length' }], usage: { total_tokens: 140, completion_tokens_details: { reasoning_tokens: 120 } } }));
    const r = await client.execute('test_connection', { probe: true, model: ids[0] });
    assert.equal(r.ok, false); assert.equal(r.authentication_verified, true); assert.equal(r.inference_verified, false);
    assert.equal(r.probe.truncated, true); assert.equal(r.probe.usage.total_tokens, 140); assert.equal(r.probe.usage.reasoning_tokens, 120);
    assert.equal(r.error.code, content === 'frase cortada' ? 'INCOMPLETE_RESPONSE' : 'OUTPUT_LIMIT_REACHED');
    assert.equal(calls.length, 2);
  }
});
test('empty successful HTTP response is distinct from valid visible text', async () => {
  const { client } = mock(() => Response.json({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] }));
  const r = await client.execute('query_model', { model: ids[0], prompt: 'Oi' });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'EMPTY_RESPONSE'); assert.equal(r.response_complete, false); assert.equal(r.authentication_verified, true);
});
test('reasoning budget is scoped to documented models and bounded by output', async () => {
  const { client, calls } = mock();
  await client.execute('query_model', { model: ids[0], prompt: 'Oi', max_tokens: 256, reasoning_budget: 64 });
  assert.equal(JSON.parse(calls[1].options.body).reasoning_budget, 64);
  const invalid = await client.execute('query_model', { model: ids[0], prompt: 'Oi', max_tokens: 16, reasoning_budget: 64 });
  assert.equal(invalid.error.code, 'INVALID_ARGUMENT');
  const unsupported = await client.execute('query_model', { model: ids[1], prompt: 'Oi', reasoning_budget: 0 });
  assert.equal(unsupported.error.code, 'UNSUPPORTED_PARAMETER');
  await client.execute('query_model', { model: ids[1], prompt: 'Oi' });
  assert.equal('reasoning_budget' in JSON.parse(calls.at(-1).options.body), false);
});
test('MCP discovery, schema, call and malformed input', async () => {
  const call = (method, params) => handleMcp(new Request('https://private.test/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), {}, async () => Response.json(catalog));
  assert.deepEqual((await (await call('server/discover')).json()).result.supportedVersions, ['2026-07-28']);
  const list = await (await call('tools/list')).json(); assert.equal(list.result.tools.length, 5);
  const result = await (await call('tools/call', { name: 'test_connection' })).json(); assert.equal(result.result.isError, false);
  const err = await (await call('tools/call', { name: 'bad' })).json(); assert.equal(err.result.isError, true);
  const bad = await handleMcp(new Request('https://private.test/mcp', { method: 'POST', body: '[' }), {}); assert.equal(bad.status, 400);
});

const chunk=(content,finish_reason='length',usage=completion.usage)=>Response.json({choices:[{message:{content},finish_reason}],usage});
const query={model:ids[0],prompt:'Continue'};
test('Alpha 10 accepts large budgets and chooses adaptive defaults',async()=>{
  const {client,calls}=mock();
  for(const [args,expected] of [[{max_tokens:16384},16384],[{prompt:'Código Python'},3072]]){
    await client.execute('query_model',{...query,...args});
    assert.equal(JSON.parse(calls.at(-1).options.body).max_tokens,expected);
  }
});
test('merge verified suffix including a split line and sum reported usage',async()=>{
  const head='def soma(a, b):\n    return a';
  const responses=[chunk(head),chunk(head.slice(-24)+' + b','stop')];
  const {client,calls}=mock(()=>responses.shift());
  const r=await client.execute('query_model',query);
  assert.equal(r.content,head+' + b');
  assert.equal(r.response_complete,true);
  assert.equal(r.usage.total_tokens,14);
  assert.equal(r.segments.length,2);
  assert.ok(JSON.parse(calls.at(-1).options.body).messages[0].content.includes(head));
});
for(const [name,next,reason] of [
  ['restart',()=>chunk('unrelated','stop'),'UNVERIFIED_JOIN'],
  ['repeat',()=>chunk('hello','stop'),'NO_PROGRESS'],
  ['quota',()=>new Response(null,{status:429}),'RATE_LIMITED'],
  ['no output',()=>chunk(null),'OUTPUT_LIMIT_REACHED']
])test('partial output on '+name,async()=>{
  let n=0;
  const {client}=mock(()=>n++?next():chunk('hello'));
  const r=await client.execute('query_model',query);
  assert.equal(r.content,'hello');
  assert.equal(r.response_complete,false);
  assert.equal(r.continuation.reason,reason);
  if(name==='quota')assert.equal(r.usage,null);
  assert.equal(n,2);
});
test('bounded continuations, opt out and validation',async()=>{
  for(const limit of [undefined,0,1,3,4]){
    let n=0;
    const {client}=mock(()=>chunk('x'.repeat(++n)));
    const r=await client.execute('query_model',{...query,max_continuations:limit});
    if(limit===4){assert.equal(n,0);assert.equal(r.ok,false);continue;}
    assert.equal(n,1+(limit??2));
    assert.equal(r.truncated,true);
  }
});
test('model metadata caps segment and insufficient context prevents continuation',async()=>{
  const client=createNvidiaClient({NVIDIA_API_KEY:'test'},async(url,opts)=>{
    if(!opts.body)return Response.json({data:[{id:ids[0],context_window:120,max_output_tokens:64}]});
    assert.equal(JSON.parse(opts.body).max_tokens,64);
    return chunk('hi');
  });
  const r=await client.execute('query_model',query);
  assert.equal(r.continuation.reason,'CONTEXT_LIMIT');
});
test('no hidden continuations in evaluation batches',async()=>{
  const {client,calls}=mock(()=>chunk('abc'));
  const r=await client.forBatch().execute('query_model',query);
  assert.equal(r.truncated,true);
  assert.equal(calls.length,2);
});
test('continuation after an interrupted identifier uses a unique line prefix',async()=>{
  const parts=[chunk('def a(): return 1\ndef second'),chunk('def second(): return 2','stop')];
  const {client}=mock(()=>parts.shift());
  const r=await client.execute('query_model',query);
  assert.equal(r.content,'def a(): return 1\ndef second(): return 2');
  assert.ok(r.response_complete);
});

function economyFixture(first,review='KEEP',finish='stop'){
  let count=0;
  const f=mock(()=>++count===1?chunk(first,finish):review instanceof Response?review:chunk(review,'stop'));
  return {...f,ask:(args={})=>f.client.execute('query_model',{...query,...args})};
}
test('compact by default with no extra generation for valid output',async()=>{
  const f=economyFixture('{"x":1}');
  const r=await f.ask({prompt:'Somente JSON'});
  assert.equal(r.review.status,'skipped');
  assert.equal(f.calls.length,2);
  assert.equal(r.note,undefined);
  const verbose=await economyFixture('{"x":1}').ask({prompt:'Somente JSON',compact:false});
  assert.ok(JSON.stringify(r).length<JSON.stringify(verbose).length);
});
test('automatic review fixes malformed JSON and counts both calls',async()=>{
  const f=economyFixture('{"x":','REPLACE\n{"x":1}');
  const r=await f.ask({prompt:'Somente JSON'});
  assert.equal(r.review.reason,'INVALID_JSON');
  assert.equal(r.review.status,'revised');
  assert.deepEqual(JSON.parse(r.content),{x:1});
  assert.notEqual(r.review.model,query.model);
  assert.equal(r.usage.total_tokens,14);
  assert.equal(f.calls.length,3);
});
test('explicit review can retain a valid answer',async()=>{
  const r=await economyFixture('OK').ask({review:'always'});
  assert.equal(r.review.status,'kept_original');
  assert.equal(r.content,'OK');
});
test('disable review independently of compact style',async()=>{
  const f=economyFixture('invalid');
  const r=await f.ask({prompt:'Only JSON',review:'off',compact:false});
  assert.equal(f.calls.length,2);
  assert.equal(JSON.parse(f.calls[1].options.body).messages[0].content,'Only JSON');
  assert.ok(r.warning);
});
for(const [label,second] of [['malformed','some text'],['invalid replacement','REPLACE\ninvalid'],['timeout',new Response(null,{status:503})]]){
  test('keep original and stop after '+label,async()=>{
    const f=economyFixture('{',second);
    const r=await f.ask({prompt:'Only JSON'});
    assert.equal(r.content,'{');
    assert.equal(r.review.status,'kept_original');
    assert.equal(f.calls.length,3);
    assert.ok(r.warning);
    if(label==='timeout')assert.equal(r.usage,null);
  });
}
test('never review partial output or accept invalid switches',async()=>{
  const f=economyFixture('partial','KEEP','length');
  for(const arg of [{compact:1},{review:'maybe'}])assert.equal((await f.ask(arg)).ok,false);
  const r=await f.ask({review:'always',max_continuations:0});
  assert.equal(r.truncated,true);
  assert.equal(f.calls.length,2);
});
test('detect unfinished code without executing it',async()=>{
  const f=economyFixture('def add(a,b): raise NotImplementedError','REPLACE\ndef add(a,b): return a+b');
  const r=await f.ask({prompt:'Python add'});
  assert.equal(r.review.status,'revised');
  assert.equal(r.content,'def add(a,b): return a+b');
});
test('cross review prefix controls the review without leaking into generation',async()=>{
  const f=economyFixture('ok');
  const r=await f.ask({prompt:'Revisão cruzada: Olá'});
  assert.equal(r.review.reason,'REQUESTED');
  assert.ok(!JSON.parse(f.calls[1].options.body).messages[0].content.includes('cruzada'));
  assert.equal(JSON.parse(f.calls[2].options.body).messages[0].role,'system');
});
test('check range materialization under an explicit complexity constraint',async()=>{
  const r=await economyFixture('x=set(range(end))','REPLACE\nx=range(end)').ask({prompt:'Python O(n log n)'});
  assert.equal(r.review.reason,'CHECK_SPACE_COMPLEXITY');
  assert.equal(r.review.status,'revised');
});
test('check early empty compound results only for Python',async()=>{
  const snippet='if not items:\n    return ([], [], 0)';
  const f=economyFixture(snippet,'REPLACE\nreturn compute(items, end)');
  const r=await f.ask({prompt:'Python function'});
  assert.equal(r.review.reason,'CHECK_EMPTY_BRANCH');
  assert.equal(r.review.status,'revised');
  assert.equal((await economyFixture(snippet).ask()).review.status,'skipped');
});
test('targeted rewrite refuses changed entry point and keeps warning',async()=>{
  const src='def f(xs):\n    if not xs: return [], []\n    return xs, xs';
  for(const bad of ['KEEP','def g(xs): return xs, xs']){
    const r=await economyFixture(src,bad).ask({prompt:'Python function'});
    assert.equal(r.content,src);
    assert.ok(r.warning);
  }
  const r=await economyFixture(src,'def f(xs): return xs, xs').ask({prompt:'Python function'});
  assert.equal(r.review.status,'revised');
});
