import test from 'node:test';
import assert from 'node:assert/strict';
import {createEvaluation} from './engine.mjs';
import {createNvidiaClient, REGISTRY} from '../nvidia.mjs';

const [lead,second]=Object.keys(REGISTRY);
const prompt='Calcule 6 vezes 7';
function fixture(custom,ids=[lead,second]){
  const calls=[];
  let time=0,reads=0;
  const client=createNvidiaClient({NVIDIA_API_KEY:'test-only'},async(url,options)=>{
    if(!options.body){
      reads++;
      return Response.json({data:ids.map(id=>({id}))});
    }
    const body=JSON.parse(options.body);
    calls.push(body);
    const outcome=custom?.(calls.length);
    if(outcome instanceof Response) return outcome;
    return Response.json({choices:[{message:{content:outcome?.text??'answer'+calls.length},
      finish_reason:outcome?.end??'stop'}],usage:{total_tokens:50}});
  });
  const engine=createEvaluation(client,()=>time);
  const call=(args,signal)=>engine.execute('orchestrate_agents',args.action==='execute'?args:{parallel:false,recovery:false,complexity:'complex',evaluate:false,consensus:false,...args},signal);
  const execute=(plan,signal)=>call({action:'execute',plan_id:plan.plan_id,confirm:true},signal);
  return {calls,call,execute,read:()=>reads,expire:()=>time=300000};
}

test('preview, independent review, bounded output and private intermediate messages',async()=>{
  const f=fixture();
  const {plan}=await f.call({prompt});
  assert.equal(f.calls.length,0);
  assert.equal(plan.output_token_limit,2560);
  assert.equal(plan.task,'reasoning');
  assert.deepEqual(plan.steps.map(x=>x.model),[lead,lead,second,lead]);
  plan.steps[0].model=second;
  const r=await f.execute(plan);
  assert.equal(f.read(),2);
  assert.equal(r.content,'answer4');
  assert.equal(f.calls[0].model,lead);
  assert.equal(r.trace.length,4);
  assert.match(f.calls[2].messages[0].content,/answer2/);
  assert.match(f.calls[3].messages[0].content,/answer3/);
  assert.doesNotMatch(JSON.stringify(r),/answer[123]|test-only/);
  assert.equal((await f.execute(plan)).error.code,'INVALID_PLAN');
});
test('confirmation cannot change the reviewed plan, old and expired plans fail',async()=>{
  const f=fixture();
  const a=await f.call({prompt}), b=await f.call({prompt});
  assert.equal((await f.execute(a.plan)).error.code,'INVALID_PLAN');
  assert.equal((await f.call({action:'execute',plan_id:b.plan.plan_id,confirm:true,prompt:'replace'})).error.code,'CONFIRMATION_MISMATCH');
  assert.equal((await f.execute(b.plan)).error.code,'INVALID_PLAN');
  const c=await f.call({prompt});
  f.expire();
  assert.equal((await f.execute(c.plan)).error.code,'INVALID_PLAN');
  assert.equal(f.calls.length,0);
});
test('strict inputs and model eligibility',async()=>{
  const f=fixture(null,[lead]);
  for(const arg of [{prompt:' '},{prompt,primary:'unknown'},{prompt,max_tokens:Infinity},{prompt,tools:[]},{prompt,confirm:true}])
    assert.equal((await f.call(arg)).error.code,'INVALID_ARGUMENT');
  assert.equal(f.read(),0);
  assert.equal((await f.call({prompt,reviewer:second})).error.code,'MODEL_NOT_LISTED');
  const {plan}=await f.call({prompt});
  assert.ok(plan.steps.every(x=>x.model===lead));
});
test('model disappearance stops before generation',async()=>{
  const ids=[lead,second];
  const f=fixture(null,ids);
  const {plan}=await f.call({prompt});
  ids.pop();
  assert.equal((await f.execute(plan)).error.code,'MODEL_NOT_LISTED');
  assert.equal(f.calls.length,0);
});
for(const status of [401,403,404,429,503]) test('no retry or synthesis after HTTP '+status,async()=>{
  const f=fixture(n=>n===3?new Response(null,{status}):null);
  const r=await f.execute((await f.call({prompt})).plan);
  assert.equal(r.failed_role,'review');
  assert.equal(r.content,undefined);
  assert.equal(f.calls.length,3);
});
test('incomplete draft is never passed to the reviewer',async()=>{
  const f=fixture(n=>n===2?{end:'length'}:null);
  const r=await f.execute((await f.call({prompt})).plan);
  assert.equal(r.error.code,'OUTPUT_LIMIT_REACHED');
  assert.equal(f.calls.length,2);
});
test('no silent context clipping or execution of previous outputs',async()=>{
  const f=fixture(()=>({text:'x'.repeat(24000)}));
  const r=await f.execute((await f.call({prompt})).plan);
  assert.equal(r.error.code,'CONTEXT_LIMIT');
  assert.equal(f.calls.length,1);
});
test('cancellation stops subsequent roles',async()=>{
  const controller=new AbortController();
  const f=fixture(()=>controller.abort());
  const r=await f.execute((await f.call({prompt})).plan,controller.signal);
  assert.equal(r.error.code,'CANCELLED');
  assert.equal(f.calls.length,1);
});
test('default pair for coding and explicit overrides',async()=>{
  const f=fixture(null,Object.keys(REGISTRY));
  const {plan}=await f.call({prompt:'Debug Python',max_tokens:256});
  assert.equal(plan.task,'coding');
  assert.equal(plan.output_token_limit,1024);
  assert.equal(plan.steps[2].model,lead);
  assert.equal(plan.steps[0].model,'nvidia/nemotron-3.5-super-vl-120b-a12b');
  await f.execute(plan);
  assert.match(f.calls[2].messages[0].content,/edge cases/);
  const p=await f.call({prompt,primary:second,reviewer:lead});
  assert.deepEqual(p.plan.steps.map(s=>s.model),[second,second,lead,second]);
});
test('concurrent confirmations never double dispatch',async()=>{
  const f=fixture();
  const {plan}=await f.call({prompt});
  const [r,s]=await Promise.all([f.execute(plan),f.execute(plan)]);
  assert.equal(r.ok,true);
  assert.equal(s.error.code,'BUSY');
  assert.equal(f.calls.length,4);
});

test('parallel roles share no draft and join before drafting',async()=>{
  let active=0,peak=0;
  const bodies=[];
  const engine=createEvaluation(createNvidiaClient({NVIDIA_API_KEY:'test'},async(url,opts)=>{
    if(!opts.body)return Response.json({data:[lead,second].map(id=>({id}))});
    const n=bodies.push(JSON.parse(opts.body).messages[0].content);
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setTimeout(resolve,5));
    active--;
    return Response.json({choices:[{message:{content:'note'+n},finish_reason:'stop'}]});
  }));
  const call=a=>engine.execute('orchestrate_agents',a.action==='execute'?a:{...a,consensus:false,evaluate:false});
  const {plan}=await call({prompt:'Debug Python',max_tokens:256});
  assert.equal(plan.max_generations,6);
  assert.equal(plan.output_token_limit,1536);
  const r=await call({action:'execute',plan_id:plan.plan_id,confirm:true});
  assert.equal(peak,2);
  assert.equal(r.trace.length,5);
  assert.match(bodies[1],/Test engineer/);
  assert.doesNotMatch(bodies[1],/note1/);
  assert.match(bodies[2],/note1.*note2/);
});
for(const status of [404,503,401,403,429,422]) test('limited recovery for '+status,async()=>{
  const f=fixture(n=>n===2?new Response(null,{status}):null);
  const {plan}=await f.call({prompt,parallel:true,recovery:true});
  const r=await f.execute(plan);
  if([404,503].includes(status)){
    assert.equal(r.recovered,true);
    assert.equal(r.trace.length,6);
    assert.equal(r.trace[2].retry,true);
    assert.notEqual(r.trace[2].model,r.trace[1].model);
  }else{
    assert.equal(r.ok,false);
    assert.equal(f.calls.length,2);
  }
});
test('recovery respects retry-after and stops after one retry',async()=>{
  for (const wait of [true,false]){
    const f=fixture(()=>new Response(null,{status:503,headers:wait?{'retry-after':'30'}:{}}));
    const r=await f.execute((await f.call({prompt,recovery:true})).plan);
    assert.equal(r.ok,false);
    assert.equal(f.calls.length,wait?1:2);
  }
});
test('skill is restricted to catalog and pinned text; no credentials or prompt sent',async t=>{
  const requests=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    requests.push(url);
    assert.equal(opts.headers,undefined);
    assert.equal(opts.body,undefined);
    assert.equal(opts.redirect,'error');
    if(url.endsWith('skills.sh.json'))return Response.json({groupings:[{title:'Agentic AI',skills:['sample']} ]});
    return new Response('---\nname: sample\n---\nREFERENCE');
  });
  const f=fixture();
  assert.equal((await f.call({prompt,skill_id:'../bad'})).error.code,'INVALID_ARGUMENT');
  assert.equal((await f.call({prompt,skill_id:'missing'})).error.code,'SKILL_NOT_FOUND');
  const p=await f.call({prompt,skill_id:'sample'});
  assert.equal(p.plan.skill.excerpt,'REFERENCE');
  await f.execute(p.plan);
  assert.equal(requests.length,2);
  assert.equal(requests[1],'https://raw.githubusercontent.com/NVIDIA/skills/main/skills/sample/SKILL.md');
  assert.match(f.calls[0].messages[0].content,/REFERENCE/);
});
test('numeric output without supporting checks carries a warning',async()=>{
  const f=fixture(n=>({text:n===4?'26':'17 * 14 + 9 = 247'}));
  const r=await f.execute((await f.call({prompt})).plan);
  assert.deepEqual(r.warnings,['NUMERIC_RESULT_NOT_CORROBORATED']);
  assert.match(f.calls[2].messages[0].content,/compact equation/);
});
