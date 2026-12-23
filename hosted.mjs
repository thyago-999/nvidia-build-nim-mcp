import { credentialRoute, userKey } from './credentials.mjs';
import { handleMcp } from './nvidia.mjs';

// Adapter for a PRIVATE authenticated host. The caller must derive the user ID
// from a verified session/token, never from untrusted request headers or JSON.
export async function handlePrivateRequest(request, env, verifiedUserId) {
  const reply = status => new Response(null, { status, headers: { 'cache-control': 'no-store' } });
  if (typeof verifiedUserId !== 'string' || !/^[a-zA-Z0-9._:@-]{1,200}$/.test(verifiedUserId)) return reply(401);
  const url = new URL(request.url);
  if (url.protocol !== 'https:' || url.origin !== env.APP_ORIGIN) return reply(403);
  const origin = request.headers.get('origin');
  if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply(403);
  if (url.pathname !== '/mcp' && url.pathname !== '/api/nvidia-key') return reply(404);
  const trusted = new Request(request);
  trusted.headers.set('oai-authenticated-user-id', verifiedUserId);
  try {
    if (url.pathname === '/api/nvidia-key') return await credentialRoute(trusted, env);
    const apiKey = await userKey(trusted, env);
    return await handleMcp(trusted, { NVIDIA_API_KEY: apiKey });
  } catch {
    return reply(503);
  }
}
