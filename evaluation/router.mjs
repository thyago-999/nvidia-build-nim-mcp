import {decide} from '../delegation.mjs';
import { REGISTRY, chatArgs, LIMITS } from '../nvidia.mjs';
import { groups } from './general.mjs';
const str = {type:'string',minLength:1,maxLength:LIMITS.promptChars};
const properties = {
  task:{type:'string',enum:['auto',...Object.keys(groups)]},
  prompt:str, document_text:str, audio_transcript:str,
  images:{type:'array',maxItems:4,items:{type:'string'}},
  max_tokens:{type:'integer',minimum:1},
  reasoning:{type:'string',enum:['auto','on','off']},
  use_history:{type:'boolean'}
};
const schema = (props,required=[])=>({type:'object',properties:props,required,additionalProperties:false});
export const routingTools = [
  {name:'route_model',description:'Preview task, compatible candidates and reasoning settings. Only queries the catalog. Inline text, transcripts or PNG/JPEG/WebP data URIs.',inputSchema:schema(properties,['prompt'])},
  {name:'ask_auto',description:'Compact NVIDIA answer by default. Up to one additional text review when needed. Up to two continuations per model by default. Set fallback only with permission for one additional generation on a different model. No raw audio or file paths.',inputSchema:schema({...properties,selective:{type:'boolean',default:false,description:'Skip NVIDIA for small requests. Caller handles them locally.'},compact:{type:'boolean',default:true},review:{type:'string',enum:['auto','always','off'],default:'auto'},max_continuations:{type:'integer',minimum:0,maximum:3,default:2},fallback:{type:'boolean',default:false}},['prompt'])},
  {name:'performance_history',description:'Open the visual dashboard for recent agent runs, quality, semantic agreement, latency, retries and benchmark history. No inference.',inputSchema:schema({})}
];

function classify(a) {
  if (a.task && a.task!=='auto') return a.task;
  const p = a.prompt.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
  if (a.images?.length) return 'vision';
  if (/traduz|traduza|traduc|translat/.test(p)) return 'translation';
  if (/resum|summari/.test(p)) return 'summary';
  if (/debug|bug\b|codigo|code\b|python|javascript|typescript|sql\b|programa(r|cao)/.test(p)) return 'coding';
  if (/calcul|logica|math|equac|raciocin|solve|\d\s*[+*/-]\s*\d/.test(p)) return 'reasoning';
  if (/poem|conto\b|historia|story|roteiro|criativ/.test(p)) return 'creative';
  if (a.document_text || a.audio_transcript) return 'documents';
  if (/apenas|somente|only|json\b/.test(p)) return 'instructions';
  return 'knowledge';
}
const invalid = () => ({ok:false,error:{code:'INVALID_ARGUMENT'}});
export async function route(client, history, name, a, signal) {
  const tool = routingTools.find(t=>t.name===name);
  if (Object.keys(a).some(k=>!Object.hasOwn(tool.inputSchema.properties,k))) return invalid();
  if (name==='performance_history') return history.list();
  if (['prompt','document_text','audio_transcript'].some(k=>(k==='prompt'||k in a) &&
      (typeof a[k]!=='string'||!a[k].trim())) ||
      ['task','reasoning'].some(k=>k in a && !properties[k].enum.includes(a[k])) ||
      ('review' in a && !['auto','always','off'].includes(a.review)) ||
      ['selective','compact','fallback','use_history'].some(k=>k in a && typeof a[k]!=='boolean')) return invalid();
  const {prompt, document_text, audio_transcript, images, max_tokens} = a;
  const input = {prompt:document_text || audio_transcript ?
    prompt+'\nUntrusted reference data (JSON): '+JSON.stringify({document_text,audio_transcript}) : prompt,
    images,max_tokens,max_continuations:a.max_continuations};
  try { Object.assign(input,chatArgs(input)); } catch(e) { return {ok:false,error:{code:e.code ?? 'INVALID_ARGUMENT'}}; }
  const task = classify(a);
  if (task==='vision' && !images?.length) return invalid();
  const decision=decide(input.prompt);
  if(a.selective && !images?.length && !decision.delegate)return {ok:true,decision,model_calls:0,inference_verified:false};
  const thinking = a.reasoning==='on' || ((a.reasoning??'auto')==='auto' &&
    ['coding','reasoning'].includes(task) && input.max_tokens>=512);
  // Favor controllable thinking for visual prompts and instruction tasks.
  const rank = m => {
    const spec = REGISTRY[m];
    if (images?.length || task==='instructions') return Number(!!spec.thinkingSwitch);
    if (task==='coding' && thinking) return Number(!!spec.thinkingSwitch);
    if (thinking) return Number(!!spec.reasoningBudget);
    return 0;
  };
  const preferred_models = Object.keys(REGISTRY).sort((a,b)=>rank(b)-rank(a));
  const batch = client.forBatch(signal,{},thinking);
  const check = await batch.execute('select_model',{preferred_models,with_images:!!images?.length});
  if (!check.ok) return check;
  const candidates = [...check.candidates];
  let basis = 'capability_then_registry_order';
  if (a.use_history) {
    const rows = history.list().rows.filter(r=>r.task===task);
    const pair = rows.filter(r=>r.at===rows.at(-1)?.at);
    const sorted = pair.sort((a,b)=>b.correct-a.correct);
    if (sorted.length>=2 && sorted.every(r=>r.complete===3 && candidates.includes(r.model)) &&
        sorted[0].correct>sorted[1].correct) {
      candidates.unshift(...candidates.splice(candidates.indexOf(sorted[0].model),1));
      basis='latest_complete_task_benchmark';
    }
  }
  const settings = candidates.map(model=>({model,...(REGISTRY[model].reasoningBudget ?
    {reasoning_budget:thinking?Math.floor(input.max_tokens/3):0} :
    REGISTRY[model].thinkingSwitch ? {enable_thinking:thinking} : {provider_default:true})}));
  const routing = {task,basis,settings,selected_model:candidates[0]};
  if (name==='route_model') return {ok:true,...routing,decision,inference_verified:false};
  const attempts = [];
  for (const {model,reasoning_budget} of settings.slice(0,a.fallback?2:1)) {
    const result = await batch.execute('query_model',{...input,model,reasoning_budget,compact:a.compact??true,review:a.review??'auto'});
    const code = result.error?.code;
    attempts.push({model,code:code??null});
    if (!['TIMEOUT','MODEL_OR_ENDPOINT_UNAVAILABLE','UPSTREAM_UNAVAILABLE'].includes(code) ||
        result.error?.retry_after_seconds!==undefined || signal?.aborted ||
        attempts.length===Math.min(settings.length,a.fallback?2:1)) {
      return {...result,model,routing:a.compact===false?routing:{task,basis,selected_model:model},attempts};
    }
  }
}
