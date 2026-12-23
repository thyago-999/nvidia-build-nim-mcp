import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { credentialRoute, openKey, sealKey, userKey } from './credentials.mjs';
const key = 'nvapi-' + 'synthetic-test-key-'.repeat(3);
function fakeEnv() {
  const rows = new Map();
  return { rows, CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString('base64'), DB: { prepare(sql) { return { bind(...params) { return {
    async first() { const sealed = rows.get(params[0]); return sealed ? (sql.includes('SELECT sealed_key') ? { sealed_key: sealed } : { user_id: params[0] }) : null; },
    async run() { rows.set(params[0], params[1]); return { success: true }; },
  }; } }; } } };
}
const request = (method, data, extra = {}) => new Request('https://private.example/api/nvidia-key', { method, headers: { 'oai-authenticated-user-id': 'user-a', origin: 'https://private.example', 'content-type': 'application/json', ...extra }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
test('AES-GCM encrypts with independent nonce and binds the user identity', async () => {
  const env = fakeEnv(); const sealed = await sealKey(key, 'user-a', env); const another = await sealKey(key, 'user-a', env);
  assert.notEqual(sealed, another); assert.equal(sealed.includes(key), false); assert.equal(await openKey(sealed, 'user-a', env), key);
  await assert.rejects(openKey(sealed, 'user-b', env));
  await assert.rejects(openKey(sealed, 'user-a', fakeEnv()));
  const parts = sealed.split('.'); const bytes = Buffer.from(parts[2], 'base64'); bytes[0] ^= 1; parts[2] = bytes.toString('base64');
  await assert.rejects(openKey(parts.join('.'), 'user-a', env));
});
test('save and replace keep only ciphertext, status never returns key', async () => {
  const env = fakeEnv();
  assert.equal((await (await credentialRoute(request('GET'), env)).json()).configured, false);
  const response = await credentialRoute(request('POST', { apiKey: key }), env); assert.equal(response.status, 200);
  assert.equal((await response.text()).includes(key), false); assert.equal(env.rows.get('user-a').includes(key), false);
  assert.equal(await userKey(request('GET'), env), key);
  const status = await credentialRoute(request('GET'), env); assert.equal(status.headers.get('cache-control'), 'no-store');
  const data = await status.json(); assert.equal(data.configured, true); assert.deepEqual(Object.keys(data).sort(), ['configured', 'source']);
  const replacement = key + 'replacement'; await credentialRoute(request('POST', { apiKey: replacement }), env);
  assert.equal(await userKey(request('GET'), env), replacement); assert.equal(env.rows.size, 1);
});
test('rejects anonymous, cross-origin and invalid credential submissions', async () => {
  const env = fakeEnv();
  assert.equal((await credentialRoute(new Request('https://private.example/api/nvidia-key'), env)).status, 401);
  assert.equal((await credentialRoute(request('POST', { apiKey: key }, { origin: 'https://evil.example' }), env)).status, 403);
  assert.equal((await credentialRoute(request('POST', { apiKey: key }, { 'content-type': 'text/plain' }), env)).status, 415);
  assert.equal((await credentialRoute(request('POST', { apiKey: 'not-nvidia' }), env)).status, 400);
  assert.equal((await credentialRoute(request('POST', { apiKey: key, other: key }), env)).status, 400);
  assert.equal((await credentialRoute(request('POST', { apiKey: 'nvapi-' + 'a'.repeat(3000) }), env)).status, 400);
  assert.equal(env.rows.size, 0);
});
test('other users and service requests cannot obtain the saved key', async () => {
  const env = fakeEnv(); await credentialRoute(request('POST', { apiKey: key }), env);
  assert.equal(await userKey(request('GET', undefined, { 'oai-authenticated-user-id': 'user-b' }), env), '');
  assert.equal(await userKey(new Request('https://private.example/mcp'), env), '');
});
test('database failure is sanitized', async () => {
  const env = fakeEnv(); env.DB.prepare = () => { throw new Error(key); };
  const response = await credentialRoute(request('GET'), env); assert.equal(response.status, 503); assert.equal((await response.text()).includes(key), false);
});
