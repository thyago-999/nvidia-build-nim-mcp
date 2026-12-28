// Built-in cases use flat JSON objects with primitive values.
export function grade(test, text) {
  const answer = text.trim();
  const { validator, expected } = test;
  const status = ok => ({ status: ok ? 'correct' : 'wrong' });
  const invalid = { status: 'invalid_format' };
  if (validator === 'constraints') {
    const words = answer.toLowerCase().match(/\p{L}+/gu) ?? [];
    return status((test.task === 'creative' ? words.length === 6 : words.length <= 8) && expected.every(w => words.includes(w)));
  }
  if (validator === 'literal') return status(answer === expected);
  if (validator === 'integer_cents') {
    if (!/^-?(0|[1-9]\d*)$/.test(answer) || !Number.isSafeInteger(Number(answer))) return invalid;
    return status(Number(answer) === expected);
  }
  if (validator !== 'json_exact') throw new Error('Unknown validator');
  let obj;
  try { obj = JSON.parse(answer); } catch { return invalid; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return invalid;
  // Reject duplicate keys (JSON.parse alone silently keeps the last value).
  const keys = Object.keys(obj);
  const strings = answer.match(/"(?:[^"\\]|\\.)*"\s*:/g) ?? [];
  if (strings.length !== keys.length) return invalid;
  const fields = Object.entries(expected).map(([key, value]) =>
    [key, Object.hasOwn(obj, key) && obj[key] === value]);
  const extra = keys.filter(k => !Object.hasOwn(expected, k)).length;
  return { ...status(extra === 0 && fields.every(([, ok]) => ok)),
    fields: Object.fromEntries(fields), extra_fields: extra };
}

function median(values) {
  if (!values.length) return null;
  values.sort((a,b) => a-b);
  const i = Math.floor(values.length / 2);
  return (values[i] + values[Math.floor((values.length - 1) / 2)]) / 2;
}

export function summarize(plan, rows) {
  return plan.models.map(model => {
    const samples = rows.filter(r => r.model === model);
    const complete = samples.filter(r => ['correct','wrong','invalid_format'].includes(r.status));
    const times = complete.map(r => r.elapsed_ms).filter(Number.isFinite);
    const totals = samples.map(r => r.usage?.total_tokens).filter(Number.isSafeInteger);
    const attempted = samples.filter(r => r.status !== 'skipped').length;
    const responses = samples.filter(r => !['skipped','error'].includes(r.status)).length;
    const correct = complete.filter(r => r.status === 'correct').length;
    return { model, attempted, responses, planned: plan.cases.length, complete: complete.length,
      correct, accuracy: complete.length ? correct / complete.length : null,
      availability: attempted ? responses / attempted : null,
      coverage: complete.length / plan.cases.length,
      timeouts: samples.filter(r => r.code === 'TIMEOUT' && r.status === 'error').length,
      skipped: samples.length - attempted,
      truncated: samples.filter(r => r.status === 'truncated').length,
      error_codes: [...new Set(samples.filter(r => r.status === 'error').map(r => r.code))],
      median_ms: median(times), timed_samples: times.length,
      reported_tokens: totals.length ? totals.reduce((a,b) => a+b, 0) : null,
      token_samples: totals.length };
  });
}

// Only internal reports generated from a validated, unique, paired plan reach here.
export function recommend({ summary, plan }) {
  const ranked = [...summary].sort((a,b) => b.correct - a.correct);
  const reason = ranked.some(r => r.complete !== r.planned) ? 'incomplete_pairs'
    : plan.cases.length < 3 ? 'too_few_cases'
    : ranked[0].correct === ranked[1].correct ? 'tie' : 'most_exact_matches';
  // A poor response and a missing observation are different outcomes.
  const order = metric => summary.filter(s => s[metric] !== null)
    .sort((a,b) => b[metric] - a[metric])
    .map(s => ({ model:s.model, value:s[metric], samples:metric === 'accuracy' ? s.complete : s.attempted }));
  return { by_accuracy:order('accuracy'), by_availability:order('availability'),
    model: reason === 'most_exact_matches' ? ranked[0].model : null,
    reason, exploratory: true, cases: plan.cases.length, summary };
}
