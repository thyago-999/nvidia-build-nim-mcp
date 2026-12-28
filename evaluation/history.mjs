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
  function cleanAgent({run,task,at,model,role,retry,elapsed_ms,complete,code,agreement}) {
    if(!Object.hasOwn(REGISTRY,model)||!Object.hasOwn(groups,task)||!Number.isSafeInteger(at)||
       !Number.isFinite(elapsed_ms)||elapsed_ms<0||typeof complete!=='boolean'||typeof retry!=='boolean'||
       !/^[a-f0-9-]{36}$/.test(run)||!['plan','draft','specialist','review','final','vote_a','vote_b'].includes(role)||
       !(code===null||/^[A-Z_]{1,64}$/.test(code))||
       ![null,'disabled','exact_match','different_outputs','insufficient_models','final_differs'].includes(agreement))
      throw Error('Invalid agent history');
    return {run,task,at,model,role,retry,elapsed_ms,complete,code,agreement};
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
