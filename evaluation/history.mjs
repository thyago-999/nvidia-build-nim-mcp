import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { REGISTRY } from '../nvidia.mjs';
import { groups } from './general.mjs';

export const location = join(homedir(), '.nim-mcp', 'history-v3.json');
export function history(file) {
  let rows = [], warning = null;
  const fields = ['planned','attempted','complete','correct','median_ms','reported_tokens','responses'];
  function clean(r) {
    if (!Object.hasOwn(REGISTRY,r.model) || !Object.hasOwn(groups,r.task) ||
        !Number.isSafeInteger(r.at) || fields.some(k => !(Number.isFinite(r[k]) && r[k]>=0) &&
          !(r[k]===null && ['median_ms','reported_tokens'].includes(k)))) throw Error('Invalid history');
    return {model:r.model,task:r.task,at:r.at,...Object.fromEntries(fields.map(k=>[k,r[k]]))};
  }
  if (file) {
    try { rows = JSON.parse(readFileSync(file,'utf8')).slice(-120).map(clean); }
    catch (e) { if (e.code !== 'ENOENT') warning = 'HISTORY_READ_FAILED'; }
  }
  return {
    list: () => ({ok:true, rows:structuredClone(rows), persistent:!!file && !warning, warning}),
    record(task, summary, at) {
      if (!Object.hasOwn(groups,task)) return;
      rows = rows.concat(summary.map(s => clean({...s,task,at}))).slice(-120);
      if (!file || warning) return;
      try {
        mkdirSync(dirname(file),{recursive:true,mode:0o700});
        const tmp = file + '.' + randomUUID();
        writeFileSync(tmp,JSON.stringify(rows),{mode:0o600,flag:'wx'});
        renameSync(tmp,file);
      } catch { warning = 'HISTORY_WRITE_FAILED'; }
    }
  };
}
