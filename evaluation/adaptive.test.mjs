import test from 'node:test';
import assert from 'node:assert/strict';
import {createEvaluation} from './engine.mjs';
import {createNvidiaClient,REGISTRY} from '../nvidia.mjs';
import {complexityOf,needsRevision} from './adaptive.mjs';

const grade=(correctness,clarity=4)=>JSON.stringify({
  votes:'equivalent',synthesis:correctness?'equivalent':'contradictory',
  correctness,relevance:4,coverage:4,clarity
});
const prompt='Calcule 7 vezes 6. Apenas o número.';
function fixture(second=grade(4),first=grade(0),edit='42'){
  const grades=[first,second];
  let calls=0;
  const engine=createEvaluation(createNvidiaClient({NVIDIA_API_KEY:'demo'},async(url,opts)=>{
    if(!opts.body)return Response.json({data:Object.keys(REGISTRY).map(id=>({id}))});
    calls++;
    const content=opts.body.includes('text evaluator')?grades.shift():
      opts.body.includes('Correct the previous answer')?edit:calls===3?'90':'42';
    if(!content)return new Response(null,{status:503});
    return Response.json({choices:[{message:{content},finish_reason:'stop'}]});
  }));
  const preview=args=>engine.execute('orchestrate_agents',{prompt,...args});
  const execute=async args=>{
    const {plan}=await preview(args);
    const r=await engine.execute('orchestrate_agents',{action:'execute',confirm:true,plan_id:plan.plan_id});
    assert.ok(calls<=plan.max_generations);
    return r;
  };
  return {preview,execute,history:()=>engine.execute('performance_history',{})};
}

test('automatic routing reserves one recovery and at most two revision calls',async()=>{
  const f=fixture();
  for(const [request,level,n] of [[prompt,'simple',4],['Compare dois caminhos','standard',6],['Debug Python e crie testes','complex',8]]){
    const {plan}=await f.preview({prompt:request,max_tokens:512});
    assert.equal(plan.complexity.level,level);
    assert.equal(plan.generations,n);
    assert.equal(plan.max_generations,n+3);
    assert.equal(plan.output_token_limit,(n+2)*512);
  }
});
test('manual mode and switches preserve generation limits',async()=>{
  const {preview}=fixture();
  const {plan}=await preview({complexity:'complex',evaluate:false,recovery:false});
  assert.equal(plan.max_generations,7);
  assert.equal(plan.autocorrect,false);
  assert.equal((await preview({complexity:'unknown'})).ok,false);
  assert.equal((await preview({autocorrect:1})).ok,false);
  assert.equal(complexityOf('a'.repeat(1500),'knowledge').level,'complex');
});
test('grade boundary and relevance guard',()=>{
  const low=(score,relevance)=>needsRevision({quality:{score,rubric:{correctness:4,relevance}}});
  assert.ok(low(59,4));
  assert.ok(low(80,1));
  assert.equal(low(60,2),false);
});
test('poor correctness triggers one edit even at 75; persist only measurements',async()=>{
  const f=fixture();
  const r=await f.execute();
  assert.deepEqual(r.correction,{status:'accepted',before:75,after:100});
  assert.equal(r.content,'42');
  assert.equal(r.consensus.status,'exact_match');
  assert.deepEqual(r.warnings,[]);
  assert.deepEqual(r.trace.slice(-2).map(s=>s.role),['correct','reassess']);
  const h=await f.history();
  assert.equal(h.agents.find(x=>x.role==='final').correction,'accepted');
  assert.equal(h.agents.at(-1).role,'reassess');
  assert.ok(!JSON.stringify(h).includes(prompt));
});
for(const [name,grade2,edit] of [
  ['regression',grade(4,3)],['unavailable judge',null],['invalid judge','oops'],
  ['still weak',grade(1)],['unchanged',grade(4),'90'],['conflict',grade(4),'35'],['failed edit',grade(4),null]
])test('keep original on '+name,async()=>{
  const r=await fixture(grade2,grade(0),edit).execute();
  assert.equal(r.content,'90');
  assert.equal(r.correction.status,'kept_original');
  assert.ok(r.warnings.includes('LOW_ESTIMATED_QUALITY'));
  assert.equal(r.trace.filter(x=>x.role==='correct').length,1);
});
test('missing evaluation or explicit opt out never initiates editing',async()=>{
  assert.equal((await fixture(null,'invalid').execute()).correction.status,'unscored');
  assert.equal((await fixture().execute({autocorrect:false})).correction.status,'disabled');
});
