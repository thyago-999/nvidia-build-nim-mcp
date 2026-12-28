import { history, location } from './history.mjs';
import { pathToFileURL } from 'node:url';

export function render(rows) {
  const escape = x => String(x??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const records = [...rows].reverse().map(r => {
    const cols = [new Date(r.at).toISOString().slice(0,16).replace('T',' '), r.task, r.model,
      r.complete ? r.correct+'/'+r.complete : '—', r.complete+'/'+r.planned,
      r.responses+'/'+r.attempted, r.median_ms, r.reported_tokens];
    return '<tr>'+cols.map(x=>'<td>'+escape(x)+'</td>').join('')+'</tr>';
  });
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>NIM MCP · Avaliações locais</title>
<style>body{background:#0c1820;color:#ecf4f7;font:16px system-ui;margin:5vw}
small,th{color:#82e3c5}main{overflow:auto}table{width:100%;border-collapse:collapse;background:#142630}
td,th{text-align:left;padding:14px;border-bottom:1px solid #29414e;white-space:nowrap}
td:nth-child(4){color:#b7ed82}p{color:#b6cad6;max-width:78ch;line-height:1.6}</style>
<small>NIM MCP · ALPHA 3</small><h1>Avaliações locais</h1>
<p>Cada linha mostra um modelo em um lote. Compare resultados apenas para casos e parâmetros equivalentes. A mediana considera respostas completas. Tokens incluem apenas valores informados.</p>
<main><table><thead><tr><th>UTC</th><th>Tarefa</th><th>Modelo</th><th>Acertos / completas</th>
<th>Completas / previstas</th><th>Respostas / tentativas</th><th>Mediana (ms)</th><th>Tokens</th></tr></thead>
<tbody>${records.join('')}</tbody></table></main>
${rows.length?'':'<p>Sem avaliações gerais salvas. Ative --evaluation --history e execute um lote.</p>'}</html>`;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const data = history(location).list();
  if (data.warning) throw Error(data.warning);
  process.stdout.write(render(data.rows));
}
