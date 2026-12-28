// Offline demonstration. Both responses are fixtures, not model evaluations.
import { createNvidiaClient, REGISTRY } from '../nvidia.mjs';
import assert from 'node:assert/strict';

const models = Object.keys(REGISTRY).slice(0, 2);
const prompt = 'Explain cash flow in one sentence.';
const answers = [
  'Cash flow tracks money coming into and going out of a business.',
  'If a shop collects $500 and pays $350 this week, its net cash flow is +$150.',
];

async function mockNvidia(url, options) {
  if (url.endsWith('/models')) return Response.json({ data: models.map(id => ({ id })) });
  assert.ok(url.endsWith('/chat/completions'));
  const request = JSON.parse(options.body);
  assert.equal(request.messages.at(-1).content, prompt);
  const content = answers[models.indexOf(request.model)];
  assert.ok(content);
  return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
}

const client = createNvidiaClient({ NVIDIA_API_KEY: 'offline-fixture' }, mockNvidia);
const result = await client.execute('compare_models', { models, prompt, max_tokens: 128 });
assert.equal(result.partial, false);
assert.deepEqual(result.results.map(row => row.content), answers);
console.log('OFFLINE DEMO | Simulated answers\n' + prompt);
for (const [i, row] of result.results.entries()) console.log('Example ' + (i + 1) + ': ' + row.content);
