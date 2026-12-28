import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { REGISTRY } from '../nvidia.mjs';
import { groups } from './general.mjs';

export const location = join(homedir(), '.nim-mcp', 'history-v3.json');
export function history(file) {
  let agents=[], rows = [], warning = null;
  const fields = ['planned','attempted','complete','correct','median_ms','reported_tokens','responses'];
  function clean(r) {
    if (!Object.hasOwn(REGISTRY,r.model) || !Object.hasOwn(groups,r.task) ||
        !Number.isSafeInteger(r.at) || fields.some(k => !(Number.isFinite(r[k]) && r[k]>=0) &&
          !(r[k]===null && ['median_ms','reported_tokens'].includes(k)))) throw Error('Invalid history');
    return {model:r.model,task:r.task,at:r.at,...Object.fromEntries(fields.map(k=>[k,r[k]]))};
  }
  function cleanAgent({run,task,at,model,role,retry,elapsed_ms,complete,code,agreement,semantic,score,rubric,duration_ms,complexity,correction,before}) {
    if(!Object.hasOwn(REGISTRY,model)||!Object.hasOwn(groups,task)||!Number.isSafeInteger(at)||
       !Number.isFinite(elapsed_ms)||elapsed_ms<0||typeof complete!=='boolean'||typeof retry!=='boolean'||
       !/^[a-f0-9-]{36}$/.test(run)||!['plan','draft','specialist','review','final','vote_a','vote_b','assess','correct','reassess'].includes(role)||
       !(code===null||/^[A-Z_]{1,64}$/.test(code))||
       ![null,'disabled','exact_match','different_outputs','insufficient_models','final_differs'].includes(agreement))
      throw Error('Invalid agent history');
    const row={run,task,at,model,role,retry,elapsed_ms,complete,code,agreement};
    if(role==='final' && semantic!==undefined){
      if(![null,'identical','equivalent','contradictory','not_applicable','uncertain','unavailable'].includes(semantic) ||
         !(duration_ms===null || (Number.isFinite(duration_ms)&&duration_ms>=0)) ||
         !(score===null || (Number.isInteger(score)&&score>=0&&score<=100)))throw Error('Invalid score');
      const keys=['correctness','relevance','coverage','clarity'];
      if(score!==null&&keys.some(k=>!Number.isInteger(rubric?.[k])||rubric[k]<0||rubric[k]>4))throw Error('Invalid rubric');
      Object.assign(row,{semantic,score,duration_ms,rubric:score===null?null:Object.fromEntries(keys.map(k=>[k,rubric[k]]))});
    }
    if(role==='final' && ['simple','standard','complex'].includes(complexity)){
      row.complexity=complexity;
      if(['accepted','not_needed','kept_original','disabled','unscored'].includes(correction))row.correction=correction;
      if(Number.isInteger(before)&&before>=0&&before<=100)row.before=before;
    }
    return row;
  }
  if (file) {
    try {
      const data=JSON.parse(readFileSync(file,'utf8'));
      rows=(Array.isArray(data)?data:data.rows).slice(-120).map(clean);
      agents=(data.agents??[]).slice(-120).map(cleanAgent);
    }
    catch (e) { if (e.code !== 'ENOENT') warning = 'HISTORY_READ_FAILED'; }
  }
  function persist(){
      if (!file || warning) return;
      try {
        mkdirSync(dirname(file),{recursive:true,mode:0o700});
        const tmp = file + '.' + randomUUID();
        writeFileSync(tmp,JSON.stringify({rows,agents}),{mode:0o600,flag:'wx'});
        renameSync(tmp,file);
      } catch { warning = 'HISTORY_WRITE_FAILED'; }
  }
  return {
    recordAgents(events){agents=agents.concat(events.map(cleanAgent)).slice(-120);persist();},
    list: () => ({ok:true, rows:structuredClone(rows), agents:structuredClone(agents), persistent:!!file && !warning, warning}),
    record(task, summary, at) {
      if (!Object.hasOwn(groups,task)) return;
      rows = rows.concat(summary.map(s => clean({...s,task,at}))).slice(-120);
      persist();
    }
  };
}
