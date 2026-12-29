// Decisions are local heuristics, not estimates of Codex quota.
export function decide(prompt,mode='auto'){
  const text=prompt.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
  if(mode==='force')return {delegate:true,reason:'EXPLICIT'};
  if(mode==='local')return {delegate:false,reason:'LOCAL_ONLY'};
  const substantial=/\b(modulo|module|parser|benchmark|refator\w*|refactor\w*|pipeline|algoritmo|algorithm|otimiz\w*|optimi[sz]\w*|complexidade|complexity|testes|tests)\b|\bo\(n/.test(text);
  if(substantial)return {delegate:true,reason:'STRUCTURED_TASK'};
  return text.length>=220 ? {delegate:true,reason:'LONG_REQUEST'} : {delegate:false,reason:'SHORT_REQUEST'};
}

export function performanceCheck(source){
  const warnings=[];
  const lines=source.split('\n');
  const heads=new Set(Array.from(source.matchAll(/\b(\w+)\[(?:head|front|inicio|início)\]/gi),m=>m[1]));
  const depths=[];
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    if(!line||/^(#|\/\/)/.test(line))continue;
    const indent=lines[i].length-lines[i].trimStart().length;
    while(depths.length && depths.at(-1)>=indent)depths.pop();
    if(/^(?:async\s+)?(?:for|while)\b|\.forEach\s*\(/.test(line))depths.push(indent);
    if(!depths.length)continue;
    const queue=line.match(/^while\s+(\w+)\s+and\s+/)?.[1];
    const code=/^while\s+.*len\(\w+\)\s*>\s*head.*\[tail\s*-\s*1\]/.test(line)?'UNGUARDED_QUEUE_TAIL':
      queue && heads.has(queue) && line.includes(queue+'[-1]') ? 'UNGUARDED_QUEUE_HEAD':
      /\b(\w+)\s*=\s*\1\[\s*1\s*:\s*\]|\bdel\s+\w+\[0\]/.test(line)?'FRONT_COPY':
      /\.pop\(\s*0\s*\)|\.shift\(\s*\)|\.insert\(\s*0\s*,|\.unshift\(/.test(line)?'FRONT_MOVE':
      /\b(?:sorted|sort)\s*\(|\.sort\(/.test(line)?'REPEATED_SORT':
      /\b(?:max|min|sum)\s*\(\s*\w+\[[^\]]*:[^\]]*\]/.test(line)?'WINDOW_RESCAN':null;
    if(code)warnings.push({code,line:i+1});
    if(warnings.length>=6)break;
  }
  return {method:'static',warnings};
}

export const fileTool={
  name:'delegate_code',
  description:'Use for source files. Short tasks return a local recommendation without contacting NVIDIA. force delegates explicitly. Saves completed code only, returns a private file reference without source. No code execution. One optional review and up to two continuations.',
  inputSchema:{type:'object',additionalProperties:false,required:['prompt','filename'],properties:{
    prompt:{type:'string',minLength:1,maxLength:23500},filename:{type:'string',maxLength:100},
    mode:{type:'string',enum:['auto','local','force'],default:'auto'},model:{type:'string'},
    review:{type:'string',enum:['auto','always','off'],default:'auto'},
    max_tokens:{type:'integer',minimum:1},max_continuations:{type:'integer',minimum:0,maximum:2,default:2}
  }},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true}
};
export function validFile(name){
  return typeof name==='string' && name.length<=100 &&
    /^(?!con\.|prn\.|aux\.|nul\.|(?:com|lpt)\d\.)[a-z0-9_][a-z0-9_-]*\.(py|js|mjs|ts|tsx|jsx|go|rs|java|cpp|c|h|cs|sql|rb|php|lua|swift|kt|css|html|json|txt)$/i.test(name);
}
export async function delegateCode(a,client,save,signal){
  const error=code=>({ok:false,error:{code}});
  if(!a||typeof a!=='object'||Object.keys(a).some(k=>!Object.hasOwn(fileTool.inputSchema.properties,k))||
    !validFile(a.filename)||typeof a.prompt!=='string'||!a.prompt.trim()||a.prompt.length>23500||
    !['auto','local','force'].includes(a.mode===undefined?'auto':a.mode)||
    (a.review!==undefined&&!['auto','always','off'].includes(a.review))||
    (a.max_tokens!==undefined&&(!Number.isSafeInteger(a.max_tokens)||a.max_tokens<1))||
    (a.max_continuations!==undefined&&![0,1,2].includes(a.max_continuations))||
    (a.model!==undefined&&(typeof a.model!=='string'||!a.model.trim())))return error('INVALID_ARGUMENT');
  const decision=decide(a.prompt,a.mode);
  if(!decision.delegate)return {ok:true,decision,saved:false,model_calls:0};
  if(!save)return error('OUTPUT_DISABLED');
  if(signal?.aborted)return error('CANCELLED');
  const constraints=/sliding|janela|monotonic/i.test(a.prompt) && /python|\.py$/i.test(a.prompt+' '+a.filename) ?
    ' For Python monotonic queues with no imports, expire indices before insertion. Never slice off the front. Use a dynamic list q = [] with append and pop, never a preallocated list or a tail variable. Use a head offset and guard tail removal with len(q) > head, even after the active region becomes empty.' : '';
  const prompt='Write complete source code for '+a.filename+'. Only code, no markdown. Preserve all requirements. Avoid front removal from arrays in loops and repeated scans of sliding windows.'+constraints+'\n'+a.prompt;
  const r=await client.forBatch(signal,{},false).execute('query_model',{
    model:a.model??'nvidia/nemotron-3.5-lightning-30b-a3b',prompt,temperature:0,compact:true,
    review:a.review??'auto',max_tokens:a.max_tokens,max_continuations:a.max_continuations??2});
  const info={decision,model:r.model,usage:r.usage,elapsed_ms:r.elapsed_ms,review:r.review,continuation:r.continuation};
  if(!r.response_complete||!r.content?.trim())return {...info,...error(r.error?.code??'INCOMPLETE_OUTPUT'),saved:false};
  const code=r.content;
  const performance=performanceCheck(code);
  if(performance.warnings.length || r.warning || /^\s*```/m.test(code) || code.includes('\0'))
    return {...info,performance,...error('VALIDATION_FAILED'),saved:false};
  const bytes=new TextEncoder().encode(code).length;
  if(bytes>65536)return {...info,...error('FILE_TOO_LARGE'),saved:false};
  if(signal?.aborted)return error('CANCELLED');
  try{
    const file=await save(a.filename,code);
    return {ok:true,...info,performance,saved:true,file:{...file,filename:a.filename,bytes,lines:code.trimEnd().split('\n').length}};
  }catch(e){return {...info,...error(e.code==='EEXIST'?'FILE_EXISTS':'WRITE_FAILED'),saved:false};}
}
