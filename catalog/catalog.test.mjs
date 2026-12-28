import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalog} from './index.mjs';
import {createEvaluation} from '../evaluation/engine.mjs';

const sample = url => {
  if (url.endsWith('/models')) return JSON.stringify({data:[
    {id:'nvidia/new-model',owned_by:'nvidia',context_window:4096},
    {id:'nvidia/nemotron-3.5-super-vl-120b-a12b'},
    {id:'../../leak'},{id:'https://evil.invalid'}
  ]});
  if (url.endsWith('README.md')) return '- **Tool Calling Agent**: See [tool_calling/README.md](tool_calling/README.md) for details';
  if (url.endsWith('skills.sh.json')) return JSON.stringify({groupings:[
    {title:'Vision AI',skills:['alpha-skill','../escape','<script>','other']},
    {title:'Agentic AI',skills:['alpha-skill']}
  ]});
  return '<a data-linkbox-overlay="true" href="/nvidia/free-api-only">No GPU required</a>';
};
const fake=async url=>new Response(sample(url));

test('read-only inventory, local-only query, no auth, no redirects',async()=>{
  const calls=[];
  const search=createCatalog(async(url,opts)=>{
    calls.push(url);
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers,undefined);
    assert.equal(opts.body,undefined);
    return fake(url);
  });
  const r=await search({query:'private search'});
  assert.equal(r.total,0);
  assert.equal(r.partial,false);
  assert.equal(calls.length,4);
  assert.ok(calls.every(x=>!x.includes('private')));
  const all=await search();
  assert.equal(all.total,5);
  assert.equal(all.inference_verified,false);
  assert.ok(all.sources.every(s=>s.status==='cached'));
  assert.equal(calls.length,4);
  assert.equal(all.items.find(x=>x.id==='nvidia/new-model').chat_documented,false);
  assert.equal(all.items.find(x=>x.id.includes('super-vl')).images_documented,true);
});
test('skills merge categories, reject paths and search across fields',async()=>{
  const r=await createCatalog(fake)({kind:'skills',query:'VISION alpha_skill'});
  assert.equal(r.total,1);
  assert.deepEqual(r.items[0].categories,['Vision AI','Agentic AI']);
  assert.equal(r.items[0].url,'https://github.com/NVIDIA/skills/tree/main/skills/alpha-skill');
});
test('pagination is deterministic and agent references resolve to NVIDIA',async()=>{
  const search=createCatalog(fake);
  const first=await search({limit:2});
  const rest=await search({offset:first.next_offset});
  assert.deepEqual([...first.items,...rest.items],(await search()).items);
  assert.equal(rest.next_offset,null);
  const agents=await search({kind:'agents',query:'tool calling'});
  assert.match(agents.items[0].url,/NVIDIA\/NeMo-Agent-Toolkit\/tree\/develop\/examples\/agents\/tool_calling$/);
});
test('a blueprint cannot approve itself and there is no bypass argument',async()=>{
  const search=createCatalog(fake);
  const r=await search({kind:'blueprints'});
  assert.equal(r.sources[0].excluded,1);
  assert.equal(r.total,0);
  assert.doesNotMatch(JSON.stringify(r),/free-api-only/);
  assert.equal((await search({allow_unverified:true})).ok,false);
});
test('reject invalid inputs before any network request, including MCP dispatch',async()=>{
  let count=0;
  const search=createCatalog(()=>{count++;return fake('');});
  for(const arg of [null,[],{kind:'__proto__'},{query:' '},{query:5},{url:'http://example.org'},
    {limit:51},{limit:0},{offset:-1},{offset:1.1},{refresh:1},{api_key:'x'}])
    assert.equal((await search(arg)).error.code,'INVALID_ARGUMENT');
  assert.equal(count,0);
  assert.equal((await createEvaluation({}).execute('search_catalog',{kind:'bad'})).error.code,'INVALID_ARGUMENT');
});
test('one source failure preserves others without leaking exception text',async()=>{
  const r=await createCatalog(async url=>{
    if(url.endsWith('/models')) throw Error('private failure');
    return fake(url);
  })();
  assert.equal(r.partial,true);
  assert.equal(r.total,3);
  assert.equal(r.sources[0].count,null);
  assert.doesNotMatch(JSON.stringify(r),/private failure/);
});
test('bad format, redirects and oversized results fail closed',async()=>{
  for(const response of [new Response('not a catalog'),new Response('',{status:302}),
    new Response('x'.repeat(2097153)),new Response('x',{headers:{'content-length':'3000000'}})]) {
    const r=await createCatalog(async()=>response)({kind:'blueprints'});
    assert.equal(r.error.code,'CATALOG_UNAVAILABLE');
  }
});
test('coalesce concurrent calls, support refresh, expire stale data and never reuse stale blueprints',async()=>{
  let time=0,calls=0,down=false;
  const search=createCatalog(async url=>{
    calls++;
    if(down) throw Error();
    return fake(url);
  },()=>time);
  await Promise.all([search(),search()]);
  assert.equal(calls,4);
  await search({kind:'models',refresh:true});
  assert.equal(calls,5);
  time=300001;
  down=true;
  const r=await search();
  assert.equal(r.partial,true);
  assert.equal(r.sources[0].status,'stale');
  assert.equal(r.sources.at(-1).status,'unavailable');
  time=3600001;
  assert.equal((await search()).error.code,'CATALOG_UNAVAILABLE');
});
