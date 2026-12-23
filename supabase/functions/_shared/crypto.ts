// Encryption for secrets stored in the database (a school's Paystack secret key), plus a constant-time compare.
// Pure WebCrypto, no Deno-only code, so Vitest tests the same file the edge functions run.
// The key lives only in the edge function secrets (SECRETS_ENCRYPTION_KEY, 32 random bytes, base64). A copy of the database alone reveals nothing.
const PREFIX = 'enc:v1:';
const enc = new TextEncoder();
const toB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function importKey(keyB64: string): Promise<CryptoKey> {
  const raw = fromB64(keyB64);
  if (raw.length !== 32) throw new Error('SECRETS_ENCRYPTION_KEY must be 32 bytes, base64 encoded');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export const isEncrypted = (stored: string) => stored.startsWith(PREFIX);

/** `binding` (the school id) is authenticated with the ciphertext, so one school's stored secret cannot be copied into another school's row. */
export async function encryptSecret(plain: string, keyB64: string, binding = ''): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(binding) }, await importKey(keyB64), enc.encode(plain)));
  return `${PREFIX}${toB64(iv)}:${toB64(ct)}`;
}

/** Older rows hold the plain key; those are returned as they are (and upgraded by the caller). */
export async function decryptSecret(stored: string, keyB64: string, binding = ''): Promise<string> {
  if (!isEncrypted(stored)) return stored;
  const [iv, ct] = stored.slice(PREFIX.length).split(':');
  if (!iv || !ct) throw new Error('stored secret is damaged');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv), additionalData: enc.encode(binding) }, await importKey(keyB64), fromB64(ct));
  return new TextDecoder().decode(pt);
}

/** Compares two strings without stopping at the first difference (webhook signatures). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
