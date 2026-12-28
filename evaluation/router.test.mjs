import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNvidiaClient,REGISTRY} from '../nvidia.mjs';
import {createEvaluation} from './engine.mjs';
import {general} from './general.mjs';
import {grade} from './scoring.mjs';
import {history} from './history.mjs';
import {render} from './dashboard.mjs';

const models = Object.keys(REGISTRY);
const images = general.at(-1).images;
function fixture(status, store, ids=models) {
  const sent=[], gets=[];
  const client=createNvidiaClient({NVIDIA_API_KEY:'fixture-secret'},async(url,opts)=>{
    if(!opts.body) {gets.push(url);return Response.json({data:ids.map(id=>({id}))});}
    sent.push(JSON.parse(opts.body));
    if(sent.length===1 && status) return new Response(null,{status});
    return Response.json({choices:[{message:{content:'blue'},finish_reason:'stop'}]});
  });
  return {sent,gets,call:createEvaluation(client,Date.now,store).execute};
}
test('all 27 general probes use deterministic validators',()=>{
  assert.equal(general.length,27);
  for(const c of general) {
    const answer=Array.isArray(c.expected)?c.expected.join(' ')+' um dois tres quatro':c.expected;
    assert.equal(grade(c,answer).status,'correct');
    assert.equal(grade(c,'?').status,'wrong');
  }
});
test('catalog preview never posts data and filters incompatible IDs',async()=>{
  const {call,sent,gets}=fixture();
  const r=await call('route_model',{prompt:'cor?',images});
  assert.equal(r.task,'vision');
  assert.ok(r.settings.every(s=>REGISTRY[s.model].images));
  assert.equal(sent.length,0);
  assert.equal(gets.length,1);
  assert.equal((await fixture(null,null,['unknown']).call('route_model',{prompt:'x'})).ok,false);
});
test('adaptive reasoning and transcript handling',async()=>{
  const {call,sent}=fixture();
  await call('ask_auto',{prompt:'Calcule 2+2',max_tokens:600});
  assert.equal(sent[0].reasoning_budget,200);
  const r=await call('ask_auto',{prompt:'Resuma',audio_transcript:'Fala',document_text:'Notas'});
  assert.equal(r.routing.task,'summary');
  assert.match(sent[1].messages[0].content,/Fala.*|Notas/);
  assert.equal(sent[1].reasoning_budget,0);
  const bolt=fixture(null,null,[models[3]]);
  await bolt.call('ask_auto',{prompt:'Debug python'});
  assert.equal(bolt.sent[0].chat_template_kwargs.enable_thinking,true);
});
for (const status of [401,403,404,422,429,503,202]) test('fallback '+status,async()=>{
  const {call,sent,gets}=fixture(status);
  const r=await call('ask_auto',{prompt:'cor?',images,fallback:true});
  assert.equal(sent.length,[404,503].includes(status)?2:1);
  assert.equal(r.attempts.length,sent.length);
  assert.equal(new Set(sent.map(b=>b.model)).size,sent.length);
  assert.ok(sent.every(b=>REGISTRY[b.model].images));
  assert.equal(gets.length,1);
});
test('no fallback by default and malformed inputs fail before contacting NVIDIA',async()=>{
  const {call,sent,gets}=fixture(503);
  for(const a of [{fallback:'yes'},{images:['file:///x']},{task:'vision'},{audio:'wav'},{document_text:'x'.repeat(24000)}])
    assert.equal((await call('ask_auto',{prompt:'a',...a})).ok,false);
  assert.equal(gets.length,0);
  await call('ask_auto',{prompt:'ok'});
  assert.equal(sent.length,1);
});
test('benchmark history is opt-in, scoped and local',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'nim-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'history.json');
  const {call}=fixture(null,history(file));
  const preview=cases=>call('evaluate_models',{models:models.slice(0,2),cases});
  assert.equal((await preview(['vision1'])).error.code,'IMAGE_NOT_SUPPORTED');
  assert.equal((await preview(['translation1','knowledge1'])).error.code,'MIXED_TASKS');
  const {plan}=await preview(['translation1','translation2','translation3']);
  await call('evaluate_models',{action:'execute',plan_id:plan.plan_id,confirm:true,max_generations:6,max_output_tokens:768});
  const rows=history(file).list().rows;
  assert.equal(rows.length,2);
  assert.doesNotMatch(readFileSync(file,'utf8'),/blue|fixture-secret|Traduza/);
  assert.match(render(rows),/translation/);
  assert.doesNotMatch(render([{...rows[0],task:'<script>'}]),/<script>/);
  const store=history();
  store.record('translation',[rows[0],{...rows[1],correct:3}],Date.now());
  const next=fixture(null,store);
  const pick=use_history=>next.call('route_model',{prompt:'Traduza azul',use_history});
  assert.equal((await pick(false)).selected_model,models[0]);
  assert.equal((await pick(true)).selected_model,models[1]);
});
test('cancellation prevents a second generation',async()=>{
  const ctrl=new AbortController();
  let calls=0;
  const client=createNvidiaClient({NVIDIA_API_KEY:'demo'},async(url,opts)=>{
    if(!opts.body) return Response.json({data:models.map(id=>({id}))});
    calls++;
    ctrl.abort();
    return new Response(null,{status:503});
  });
  const r=await createEvaluation(client).execute('ask_auto',{prompt:'hi',fallback:true},ctrl.signal);
  assert.equal(calls,1);
  assert.equal(r.attempts.length,1);
});
test('vision plans supply the displayed image to both compatible models',async()=>{
  const {call,sent}=fixture();
  const {plan,images}=await call('evaluate_models',{models:models.slice(1,3),cases:['vision1']});
  await call('evaluate_models',{action:'execute',plan_id:plan.plan_id,confirm:true,max_generations:2,max_output_tokens:256});
  assert.equal(sent.length,2);
  for(const b of sent) assert.equal(b.messages[0].content[1].image_url.url,images[0][0]);
});
test('retry-after prevents fallback even with 5xx',async()=>{
  const client=createNvidiaClient({NVIDIA_API_KEY:'demo'},async(url,opts)=>opts.body
    ? new Response(null,{status:503,headers:{'retry-after':'20'}})
    : Response.json({data:models.map(id=>({id}))}));
  const r=await createEvaluation(client).execute('ask_auto',{prompt:'hi',fallback:true});
  assert.equal(r.attempts.length,1);
  assert.equal(r.error.retry_after_seconds,20);
});
test('a corrupt history is preserved and persistence is disabled',t=>{
  const dir=mkdtempSync(join(tmpdir(),'nim-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'history.json');
  writeFileSync(file,'invalid');
  const store=history(file);
  assert.equal(store.list().warning,'HISTORY_READ_FAILED');
  store.record('summary',[],Date.now());
  assert.equal(readFileSync(file,'utf8'),'invalid');
});
test('ask_auto compact routing and optional second reviewer',async()=>{
  const {call,sent}=fixture();
  const a=await call('ask_auto',{prompt:'Hi'});
  assert.equal(a.routing.settings,undefined);
  assert.equal(a.review.status,'skipped');
  assert.equal(sent.length,1);
  const b=await call('ask_auto',{prompt:'Hi',review:'always',compact:false});
  assert.ok(b.routing.settings.length);
  assert.equal(sent.length,3);
  assert.notEqual(sent[1].model,sent[2].model);
});
