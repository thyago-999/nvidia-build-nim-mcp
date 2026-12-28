import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateOutput} from './quality.mjs';
import {createEvaluation} from './engine.mjs';
import {handleMcp,createNvidiaClient,REGISTRY} from '../nvidia.mjs';
import {panelResource} from './panel.mjs';
import {Script} from 'node:vm';
const judgment={votes:'equivalent',synthesis:'equivalent',correctness:3,coverage:4,relevance:4,clarity:3};
const raw=JSON.stringify(judgment);
const votes=['Hot','Warm'].map(content=>({content}));
test('equivalent wording is separate from correctness',()=>{
  const r=evaluateOutput(raw,'different_outputs',votes,'High temperature');
  assert.equal(r.semantic,'equivalent');
  assert.equal(r.quality.score,88);
  assert.ok(r.quality.estimated);
});
test('contradictory scalar answers override judge even for large integers',()=>{
  const v=['9007199254740993','9007199254740992'].map(content=>({content}));
  assert.equal(evaluateOutput(raw,'different_outputs',v,'9007199254740992').semantic,'contradictory');
});
test('no independent votes means no semantic agreement',()=>{
  for(const s of ['disabled','insufficient_models'])assert.equal(evaluateOutput(raw,s,[],'A').semantic,'not_applicable');
});
test('malformed and out-of-range judgments are unscored',()=>{
  for(const text of ['invalid',null,raw.replace('{','{"clarity":1,'),...[
    {correctness:5},{clarity:-1},{coverage:1.1},{synthesis:'ok'},{extra:true}
  ].map(v=>JSON.stringify({...judgment,...v}))]){
    assert.equal(evaluateOutput(text,'different_outputs',votes,'A').quality,null);
  }
});
function fixture(last){
  const models=Object.keys(REGISTRY).slice(0,2);
  const mock=async(url,opts)=>{
    if(!opts.body)return Response.json({data:models.map(id=>({id}))});
    const isJudge=opts.body.includes('text evaluator');
    if(isJudge&&last instanceof Response)return last;
    return Response.json({choices:[{message:{content:isJudge?last:'42'},finish_reason:'stop'}]});
  };
  return createEvaluation(createNvidiaClient({NVIDIA_API_KEY:'demo'},mock));
}
async function run(e){
  const {plan}=await e.execute('orchestrate_agents',{prompt:'Calcule 7*6',complexity:'complex',autocorrect:false});
  assert.equal(plan.max_generations,9);
  assert.equal(plan.steps.at(-1).role,'assess');
  return e.execute('orchestrate_agents',{action:'execute',plan_id:plan.plan_id,confirm:true});
}
test('failed assessment preserves final answer',async()=>{
  const r=await run(fixture(new Response(null,{status:503})));
  assert.equal(r.content,'42');
  assert.equal(r.evaluation.quality,null);
  assert.ok(r.warnings.includes('QUALITY_UNAVAILABLE'));
});
test('MCP dashboard can be discovered and read, history exposes scores without prompt',async()=>{
  const e=fixture(raw);
  await run(e);
  const call=async(method,params={})=>(await (await handleMcp(new Request('https://example.invalid/mcp',
    {method:'POST',body:JSON.stringify({method,params,jsonrpc:'2.0',id:1})}),{},fetch,e)).json()).result;
  const {tools}=await call('tools/list');
  const uri=tools.find(t=>t.name==='performance_history')._meta.ui.resourceUri;
  assert.equal(uri,panelResource.uri);
  assert.equal((await call('resources/list')).resources[0].uri,uri);
  const resource=(await call('resources/read',{uri})).contents[0];
  assert.equal(resource.mimeType,'text/html;profile=mcp-app');
  new Script(resource.text.split('<script>')[1].split('</script>')[0]);
  const data=(await call('tools/call',{name:'performance_history',arguments:{}})).structuredContent;
  assert.equal(data.agents.find(a=>a.role==='final').score,88);
  assert.doesNotMatch(JSON.stringify(data),/Calcule/);
});
test('vote agreement never hides a contradictory or unsupported synthesis',()=>{
 const judge=extra=>evaluateOutput(JSON.stringify({...judgment,...extra}),'different_outputs',votes,'Cold');
 assert.equal(judge({synthesis:'contradictory'}).semantic,'contradictory');
 assert.equal(judge({votes:'contradictory'}).semantic,'contradictory');
 assert.equal(judge({correctness:0,relevance:0}).semantic,'uncertain');
});
