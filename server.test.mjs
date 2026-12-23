import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { handlePrivateRequest } from './hosted.mjs';
import { createNvidiaClient } from './nvidia.mjs';

test('stdio discovery works offline and rejects key arguments', () => {
  const calls = [
    { id: 1, method: 'initialize' },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
    { id: 3, method: 'tools/call', params: { name: 'query_model', arguments: { api_key: 'test-only' } } },
    { id: 4, method: 'ping' },
  ];
  const input = calls.map(r => JSON.stringify({ jsonrpc: '2.0', ...r })).join('\n') + '\n';
  const proc = spawnSync(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))],
    { input, env: { NVIDIA_API_KEY: 'fixture-only' }, encoding: 'utf8', timeout: 10000 });
  assert.equal(proc.status, 0);
  assert.equal(proc.stderr, '');
  assert.doesNotMatch(proc.stdout, /fixture-only|test-only/);
  const rows = proc.stdout.trim().split('\n').map(s => JSON.parse(s));
  assert.deepEqual(rows.map(row => row.id), [1, 2, 3, 4]);
  assert.equal(rows[1].result.tools.length, 5);
  assert.equal(rows[2].result.isError, true);
});

test('host adapter ignores forged identities and rejects foreign origins', async () => {
  const env = { APP_ORIGIN: 'https://private.example' };
  const make = (headers = {}) => new Request(env.APP_ORIGIN + '/mcp', {
    method: 'POST', headers: { 'oai-authenticated-user-id': 'forged', ...headers },
    body: JSON.stringify({ id: 1, method: 'tools/list', jsonrpc: '2.0' }),
  });
  assert.equal((await handlePrivateRequest(make(), env)).status, 401);
  assert.equal((await handlePrivateRequest(make({origin: 'https://foreign.example'}), env, 'alice')).status, 403);
  let identity;
  env.DB = { prepare: () => ({ bind: id => ({ first: async () => { identity = id; } }) }) };
  const ok = await handlePrivateRequest(make(), env, 'alice');
  assert.equal(identity, 'alice');
  assert.equal((await ok.json()).result.tools.length, 5);
});

test('HTTP redirects are refused without following the location', async () => {
  let count = 0;
  const client = createNvidiaClient({ NVIDIA_API_KEY: 'fixture-only' }, async (url, options) => {
    count++;
    assert.equal(url, 'https://integrate.api.nvidia.com/v1/models');
    assert.equal(options.redirect, 'manual');
    return Response.redirect('https://foreign.example', 307);
  });
  const result = await client.execute('list_models');
  assert.equal(result.error.code, 'REDIRECT_BLOCKED');
  assert.equal(count, 1);
});
