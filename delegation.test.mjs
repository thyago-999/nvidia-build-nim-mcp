import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {decide,performanceCheck,delegateCode,validFile} from './delegation.mjs';
import {localOutput} from './local-output.mjs';
import {createNvidiaClient,handleMcp,REGISTRY} from './nvidia.mjs';
import {createEvaluation} from './evaluation/engine.mjs';
const args={prompt:'Implement a Python module',filename:'main.py'};
const code='def square(x): return x ** 2';
const slow='for x in values:\n    queue.pop(0)';
function fixture(contents=[code],finish='stop'){
  let n=0;
  const fetch=async (url,opts)=>opts.body?
    Response.json({choices:[{message:{content:contents[n++]},finish_reason:finish}]}):
    Response.json({data:Object.keys(REGISTRY).map(id=>({id}))});
  const env={NVIDIA_API_KEY:'demo'};
  return {client:createNvidiaClient(env,fetch),fetch,env,count:()=>n};
}
test('local and short requests never contact a provider',async()=>{
  assert.equal(decide('a','force').delegate,true);
  for(const a of [{...args,mode:'local'},{...args,prompt:'Hello'}]){
    assert.equal((await delegateCode(a,null,null)).model_calls,0);
  }
  const client=createNvidiaClient({},async()=>{throw Error('unexpected')});
  assert.equal((await createEvaluation(client).execute('ask_auto',{prompt:'Oi',selective:true})).model_calls,0);
});
test('restricted names and unknown arguments',async()=>{
  for(const n of ['../x.py','x/1.py','x.py.exe','NUL.py','CON.py','X.py\n','/path','x.py:binary','a\\b.py','.env','x.exe'])assert.equal(validFile(n),false);
  for(const arg of [{mode:'all'},{filename:'../code.py'},{other:true},{review:1},{max_continuations:4}]){
    assert.equal((await delegateCode({...args,...arg},null,null)).error.code,'INVALID_ARGUMENT');
  }
});
test('loop cost checks and false positive guards',()=>{
  assert.deepEqual(performanceCheck(slow).warnings,[{code:'FRONT_MOVE',line:2}]);
  assert.equal(performanceCheck('for x in a:\n    b.sort()').warnings[0].code,'REPEATED_SORT');
  assert.equal(performanceCheck('while i<n:\n    max(a[i:i+k])').warnings[0].code,'WINDOW_RESCAN');
  assert.equal(performanceCheck('for x in a:\n    b.append(x)\nb.sort()').warnings.length,0);
  assert.equal(performanceCheck('for x in a:\n    # b.pop(0)\n    b.pop()').warnings.length,0);
});
test('second model can repair a performance issue',async()=>{
  const f=fixture([slow,'REPLACE\n'+code]);
  let saved;
  const r=await delegateCode(args,f.client,async(name,text)=>{saved=text;return {}});
  assert.equal(r.review.reason,'PERFORMANCE_RISK');
  assert.equal(f.count(),2);
  assert.equal(saved,code);
  assert.ok(!JSON.stringify(r).includes('square'));
});
test('reject partial, risky, oversized and fenced outputs',async()=>{
  for(const [value,finish] of [[slow,'stop'],[code,'length'],['a'.repeat(65537),'stop'],['```x','stop']]){
    const f=fixture([value],finish);
    let written=false;
    const r=await delegateCode({...args,review:'off',max_continuations:0},f.client,()=>{written=true});
    assert.ok(!r.saved);
    assert.ok(!written);
  }
});
test('MCP file output is opt in, never overwrites, no source in result',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'nim-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const f=fixture([code,'changed']);
  async function rpc(method){
    const q=new Request('https://local.invalid',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:{name:'delegate_code',arguments:args}})});
    return (await (await handleMcp(q,f.env,f.fetch)).json()).result;
  }
  assert.ok(!(await rpc('tools/list')).tools.some(x=>x.name==='delegate_code'));
  f.env.saveCode=await localOutput(dir);
  const tool=(await rpc('tools/list')).tools.find(x=>x.name==='delegate_code');
  assert.equal(tool.annotations.readOnlyHint,false);
  assert.equal(JSON.parse((await rpc('tools/call')).content[0].text).saved,true);
  assert.equal(JSON.parse((await rpc('tools/call')).content[0].text).error.code,'FILE_EXISTS');
  assert.equal(await readFile(join(dir,'main.py'),'utf8'),code);
});
test('sliding window regression: copying and stale head',()=>{
  assert.equal(performanceCheck('while x:\n    items = items[1:]').warnings[0].code,'FRONT_COPY');
  assert.equal(performanceCheck('for v in a:\n    while q and q[-1] <= v:\n        q.pop()\n    x=q[head]').warnings[0].code,'UNGUARDED_QUEUE_HEAD');
  assert.deepEqual(performanceCheck('for v in a:\n    while len(q)>head and q[-1]<=v:\n        q.pop()\n    x=q[head]').warnings,[]);
});
test('allocated buffer capacity does not establish active queue length',()=>{
  const check=performanceCheck('while len(q) > head and values[q[tail - 1]] <= v:\n    tail -= 1');
  assert.equal(check.warnings[0].code,'UNGUARDED_QUEUE_TAIL');
});
