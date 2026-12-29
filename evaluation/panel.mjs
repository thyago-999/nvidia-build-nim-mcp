export const panelResource={uri:'ui://nim/performance-v12.html',name:'Painel de agentes NVIDIA',mimeType:'text/html;profile=mcp-app'};
export const panelHTML=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NIM · Desempenho</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101715;color:#f2faf6;font:14px/1.45 system-ui,sans-serif}main{max-width:850px;margin:auto;padding:clamp(14px,4vw,32px)}header,.line{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}small,footer{color:#a9beb6;font-size:12px}b{color:#b6ed71;letter-spacing:.08em;font:600 12px monospace}h1{font-size:25px;margin:4px 0 15px;letter-spacing:-.04em}select{max-width:100%;background:#1d2a25;color:inherit;border:1px solid #465950;padding:9px;border-radius:8px;font:inherit}.box{background:#192520;border:1px solid #30423a;border-radius:14px;padding:16px;margin:12px 0}.score{font-size:35px;font-weight:650;line-height:1.2;color:#b6ed71}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin-top:18px}meter{display:block;width:100%;height:13px;accent-color:#b6ed71}meter::-webkit-meter-optimum-value{background:#b6ed71}.event{display:grid;grid-template-columns:100px 1fr 72px;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #334139;font-variant-numeric:tabular-nums}.event strong{font-size:12px;text-align:right}.event small{overflow-wrap:anywhere}.bar{background:#35433f;height:5px;border-radius:4px;margin-top:4px}.bar i{display:block;height:100%;border-radius:4px;background:#6cdac8}.bad,.bad strong{color:#ffc381}.bad i{background:#ffc381}h2{font-size:15px}footer{margin:12px 0}#state{color:#aadfcf}@media(max-width:410px){.event{grid-template-columns:80px 1fr 58px;font-size:12px}}
</style>
<main><header><div><b>NIM / ALPHA 12</b><h1>Desempenho dos agentes</h1></div><select id="runs" aria-label="Execução" hidden></select></header>
<p id="state" role="status">Carregando histórico…</p><section id="report"></section>
<footer>Notas estimadas por IA. Concordância entre respostas não garante acerto. Barras comparam a duração das chamadas, que podem ocorrer em paralelo.</footer></main>
<script>
const el=id=>document.getElementById(id),select=el('runs'),report=el('report');
const labels={identical:'Respostas idênticas',equivalent:'Sentido equivalente',contradictory:'Contradição',uncertain:'Inconclusivo',not_applicable:'Sem votos independentes',unavailable:'Sem avaliação',exact_match:'Igualdade literal',different_outputs:'Textos diferentes',final_differs:'Síntese diferente',insufficient_models:'Um único modelo',disabled:'Desativado'};
const roles={correct:'Correção',reassess:'Reavaliação',plan:'Plano',specialist:'Especialista',draft:'Rascunho',review:'Revisão',final:'Síntese',vote_a:'Voto A',vote_b:'Voto B',assess:'Avaliação'};
const tasks={coding:'Código',reasoning:'Raciocínio',summary:'Resumo',translation:'Tradução',creative:'Criação',documents:'Documentos',knowledge:'Conhecimento',instructions:'Instruções'};
const seconds=ms=>(ms/1000).toLocaleString('pt-BR',{maximumFractionDigits:2})+' s';
function node(parent,tag,text,cls){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;parent.append(n);return n}
function draw(rows){
 report.replaceChildren();
 const final=rows.find(r=>r.role==='final'&&r.complete);
 const box=node(report,'div',null,'box'),top=node(box,'div',null,'line');
 const left=node(top,'div');node(left,'small','Qualidade estimada');node(left,'div',final?.score==null?'Sem nota':final.score+'/100','score');
 const right=node(top,'div');node(right,'small','Consenso');node(right,'h2',labels[final?.semantic]||labels[final?.agreement]||'Indisponível');
 if(final?.complexity){
  const level={simple:'Simples',standard:'Intermediária',complex:'Complexa'}[final.complexity];
  const status={accepted:'Correção aceita',not_needed:'Sem necessidade de ajuste',kept_original:'Original mantida',disabled:'Correção desativada',unscored:'Sem nota'}[final.correction];
  node(box,'small',[level,status,final.correction==='accepted'?'Nota anterior '+final.before:null].filter(Boolean).join(' · '));
 }
 if(final?.rubric){const grid=node(box,'div',null,'metrics');for(const [k,title] of Object.entries({correctness:'Correção',coverage:'Cobertura',relevance:'Relevância',clarity:'Clareza'})){
 const part=node(grid,'div');const val=final.rubric[k];node(part,'span',title+' · '+val+'/4');const m=node(part,'meter');m.max=4;m.value=val;m.setAttribute('aria-label',title)}}
 const line=node(report,'div',null,'line');node(line,'h2',rows.length+' chamadas registradas');node(line,'small',final?.duration_ms!=null?'Duração total '+seconds(final.duration_ms):'Duração total indisponível');
 const max=Math.max(1,...rows.map(x=>x.elapsed_ms));
 for(const x of rows){const row=node(report,'div',null,'event'+(x.complete?'':' bad'));node(row,'span',(roles[x.role]||x.role)+(x.retry?' ↻':''));
 const detail=node(row,'div');node(detail,'small',x.model.split('/').pop()+(x.code?' · '+x.code:''));const bar=node(detail,'div',null,'bar');node(bar,'i').style.width=(100*x.elapsed_ms/max)+'%';node(row,'strong',seconds(x.elapsed_ms))}
}
function render(data){
 if(!Array.isArray(data?.agents))return;
 const map=new Map();for(const x of data.agents){if(!map.has(x.run))map.set(x.run,[]);map.get(x.run).push(x)}
 const runs=[...map.values()].reverse();select.replaceChildren();select.hidden=!runs.length;
 el('state').textContent=runs.length?'Histórico recente · '+runs.length+' execuções':'Execute uma equipe de agentes para ver as métricas.';
 runs.forEach(([x],i)=>{node(select,'option',(tasks[x.task]||x.task)+' · '+new Date(x.at).toLocaleString('pt-BR')).value=i});
 select.onchange=()=>draw(runs[select.selectedIndex]);if(runs.length)draw(runs[0]);else report.replaceChildren();
}
if(window.parent!==window){
 const send=(method,params,id)=>window.parent.postMessage({jsonrpc:'2.0',method,params,id},'*');
 window.addEventListener('message',e=>{
 if(e.source!==window.parent||e.data?.jsonrpc!=='2.0')return;
 const d=e.data;if(d.id===1&&d.result)send('ui/notifications/initialized',{});
 if(d.method==='ui/notifications/tool-result')render(d.params.structuredContent);
 });
 send('ui/initialize',{appInfo:{name:'nim-performance',version:'2.0.0-alpha.12'},appCapabilities:{},protocolVersion:'2026-01-26'},1);
 window.addEventListener('openai:set_globals',e=>render(e.detail?.globals?.toolOutput));
 render(window.openai?.toolOutput);
}else if(location.pathname==='/painel'){
 fetch('/api/performance',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(render).catch(()=>el('state').textContent='Não foi possível carregar o histórico. Entre com o ChatGPT e tente novamente.');
}
</script></html>`;
