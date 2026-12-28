# Private HTTPS deployment

[English quick start](../README.md) · [Português](../README.pt-BR.md)

For a local client, use stdio. The [host adapter](../hosted.mjs) is a component for your own private deployment. It does not provide a login system.

1. Serve the app on a dedicated HTTPS origin. Set `APP_ORIGIN` to that exact origin without a trailing slash. Authenticate and authorize every request before routing it. Derive a stable user ID from a verified server session. Never trust a caller-supplied identity header.
2. Apply [schema.sql](../schema.sql) to a D1-compatible database bound as `DB`. Store 32 random bytes encoded as base64 in the server secret `CREDENTIAL_ENCRYPTION_KEY`, separately from the database. Plan a migration before rotating the encryption key.
3. Mount [key-form.tsx](../key-form.tsx) on a private React page on that origin. Route `/api/nvidia-key` and `/mcp` to `handlePrivateRequest(request, env, verifiedUserId)`. Protect against cross-origin requests, restrict scripts and disable logging of authorization headers, bodies and responses at the proxy and host. Enforce per-user limits across instances.
4. Connect the HTTPS endpoint to a client supporting your authentication flow. Verify user isolation and discovery of all five tools before adding real credentials. Review [SKILL.md](../SKILL.md) for usage guidance in Portuguese.

Read [SECURITY.md](../SECURITY.md) before deployment. Never publish keys or private deployment details.
