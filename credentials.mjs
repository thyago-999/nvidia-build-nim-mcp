import { readBounded } from './nvidia.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const encode = bytes => btoa(String.fromCharCode(...bytes));
const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
async function master(env) {
  if (typeof env.CREDENTIAL_ENCRYPTION_KEY !== 'string') throw new Error('Credential storage unavailable');
  const raw = decode(env.CREDENTIAL_ENCRYPTION_KEY);
  if (raw.length !== 32) throw new Error('Credential storage unavailable');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealKey(value, userId, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(userId) }, await master(env), encoder.encode(value));
  return `v1.${encode(iv)}.${encode(new Uint8Array(cipher))}`;
}
export async function openKey(value, userId, env) {
  const [version, iv, ciphertext, extra] = value.split('.');
  if (version !== 'v1' || extra !== undefined || !iv || !ciphertext) throw new Error('Invalid encrypted credential');
  const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv), additionalData: encoder.encode(userId) }, await master(env), decode(ciphertext));
  return decoder.decode(clear);
}
export async function userKey(request, env) {
  const userId = request.headers.get('oai-authenticated-user-id');
  if (!userId) return '';
  if (env.DB) {
    const row = await env.DB.prepare('SELECT sealed_key FROM nvidia_credentials WHERE user_id = ?').bind(userId).first();
    if (row) return openKey(row.sealed_key, userId, env);
  }
  return '';
}
export async function credentialRoute(request, env) {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  const userId = request.headers.get('oai-authenticated-user-id');
  if (!userId) return reply({ error: 'Entre com sua conta ChatGPT para configurar a chave.' }, 401);
  if (!env.DB || !env.CREDENTIAL_ENCRYPTION_KEY) return reply({ error: 'O armazenamento seguro ainda não está disponível.' }, 503);
  try {
    if (request.method === 'GET') {
      const row = await env.DB.prepare('SELECT user_id FROM nvidia_credentials WHERE user_id = ?').bind(userId).first();
      return reply({ configured: !!row, source: row ? 'private_form' : null });
    }
    if (request.method !== 'POST') return reply({ error: 'Método não permitido.' }, 405);
    const origin = request.headers.get('origin');
    if (origin !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Origem da solicitação recusada.' }, 403);
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply({ error: 'Formato de solicitação inválido.' }, 415);
    let data;
    try { data = JSON.parse(await readBounded(request.body, 2048)); } catch { return reply({ error: 'Não foi possível ler a chave.' }, 400); }
    if (!data || typeof data !== 'object' || Object.keys(data).length !== 1 || typeof data.apiKey !== 'string') return reply({ error: 'Informe somente sua chave NVIDIA.' }, 400);
    const value = data.apiKey.trim();
    if (!/^nvapi-[A-Za-z0-9_-]{20,500}$/.test(value)) return reply({ error: 'Confira a chave NVIDIA: ela deve começar com nvapi- e estar completa.' }, 400);
    const sealed = await sealKey(value, userId, env);
    await env.DB.prepare('INSERT INTO nvidia_credentials (user_id, sealed_key) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET sealed_key = excluded.sealed_key').bind(userId, sealed).run();
    return reply({ configured: true, message: 'Chave salva com segurança. Você já pode usar o plugin em um novo chat.' });
  } catch {
    return reply({ error: 'Não foi possível acessar o armazenamento seguro. Tente novamente mais tarde.' }, 503);
  }
}
