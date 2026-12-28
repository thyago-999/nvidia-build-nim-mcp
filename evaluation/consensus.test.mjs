import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvaluation} from './engine.mjs';
import {createNvidiaClient,REGISTRY} from '../nvidia.mjs';
import {history} from './history.mjs';
const [a,b]=Object.keys(REGISTRY);
const prompt='Calcule 34 + 8. Apenas o resultado.';
function setup(outcomes=[],store=history()){
  const sent=[];
  const client=createNvidiaClient({NVIDIA_API_KEY:'fixture'},async(url,opts)=>{
    if(!opts.body)return Response.json({data:[{id:a},{id:b}]});
    const i=sent.push(JSON.parse(opts.body));
    const value=outcomes[i-1]??'42';
    if(typeof value==='number')return new Response(null,{status:value});
    return Response.json({choices:[{finish_reason:'stop',message:{content:value}}]});
  });
  const engine=createEvaluation(client,Date.now,store);
  const call=args=>engine.execute('orchestrate_agents',args);
  const preview=(args={})=>call({prompt,complexity:'complex',evaluate:false,...args});
  const run=async args=>call({action:'execute',confirm:true,plan_id:(await preview(args)).plan.plan_id});
  return {sent,run,preview,store};
}
test('votes are blind, separately sourced and confirmed in final',async()=>{
  const {run,sent,store}=setup(['42',' 42 ']);
  const r=await run();
  assert.equal(r.consensus.status,'exact_match');
  assert.equal(sent.length,7);
  assert.equal(sent[0].messages[0].content,sent[1].messages[0].content);
  assert.notEqual(sent[0].model,sent[1].model);
  assert.ok(!sent[1].messages[0].content.includes('42'));
  assert.equal(store.list().agents.length,7);
});
for(const [expected,replies] of [
  ['different_outputs',['42','43']],
  ['final_differs',['43','43']],
  ['insufficient_models',[503,'42']]
])test(expected,async()=>{
  const r=await setup(replies).run();
  assert.equal(r.consensus.status,expected);
  assert.ok(r.warnings.includes('NO_EXACT_CONSENSUS'));
});
test('consensus requires distinct models and respects sequential budget',async()=>{
  const {preview}=setup();
  assert.equal((await preview({primary:a,reviewer:a})).error.code,'CONSENSUS_REQUIRES_TWO_MODELS');
  assert.equal((await preview({consensus:'false'})).error.code,'INVALID_ARGUMENT');
  const {plan}=await preview({parallel:false,max_tokens:256});
  assert.deepEqual(plan.steps.map(s=>s.wave),[1,2,3,4,5,6]);
  assert.equal(plan.output_token_limit,1792);
});
test('prefer measured completion then speed for paired same-task votes, respect overrides',async()=>{
  const {preview,store}=setup();
  const record=(n,failed=false)=>store.recordAgents([a,b].map((model,i)=>({
    run:String(n).padStart(36,'0'),task:'reasoning',at:Date.now(),model,role:i?'vote_b':'vote_a',
    retry:false,elapsed_ms:i?100:500,complete:!i||!failed,code:i&&failed?'TIMEOUT':null,agreement:null
  })));
  record(1);
  assert.equal((await preview()).plan.steps[0].model,a);
  record(2);
  const {plan}=await preview();
  assert.equal(plan.basis,'agent_performance');
  assert.equal(plan.steps[0].model,b);
  assert.equal((await preview({primary:a})).plan.steps[0].model,a);
  assert.deepEqual((await preview({use_history:false})).plan.ranking,[]);
  assert.deepEqual((await preview({prompt:'Debug Python'})).plan.ranking,[]);
  record(3,true);
  assert.equal((await preview()).plan.steps[0].model,a);
});
test('old local history migrates, bounded memory excludes prompts and answers',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'alpha7-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'history.json');
  writeFileSync(file,'[]');
  const {run,store}=setup(['SECRET_ANSWER'],history(file));
  await run();
  const events=store.list().agents;
  for(let i=0;i<20;i++)store.recordAgents(events);
  assert.equal(history(file).list().agents.length,120);
  assert.doesNotMatch(readFileSync(file,'utf8'),/SECRET_ANSWER|Calcule|fixture/);
});
