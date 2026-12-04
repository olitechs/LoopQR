// Small crypto helpers for POS connections. Everything here runs only inside
// Edge Functions with the service-role key.
//
// Credential key rotation:
//   POS_ENCRYPTION_KEYS='{"2":"new-secret","1":"old-secret"}'
//   POS_ENCRYPTION_KEY_VERSION=2
// New ciphertext is written as v<version>:<iv>:<ciphertext>. Decryption looks
// up the version in the keyring, so old credentials stay readable until they
// are re-encrypted. If POS_ENCRYPTION_KEYS is absent, POS_ENCRYPTION_KEY and
// then the service-role key are used as a single version-1 style key. No
// hard-coded fallback key is ever used.

const encoder = new TextEncoder();

export function randomHex(bytes = 32): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return [...buffer].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await hmacKey(secret);
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hmacSha256Base64(secret: string, message: string): Promise<string> {
  const key = await hmacKey(secret);
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toBase64(new Uint8Array(digest));
}

export function currentKeyVersion(): number {
  const raw = Deno.env.get("POS_ENCRYPTION_KEY_VERSION")?.trim();
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

interface Keyring {
  keys: Map<number, string>;
  current: number;
}

function keyring(): Keyring {
  const current = currentKeyVersion();
  const keys = new Map<number, string>();
  const raw = Deno.env.get("POS_ENCRYPTION_KEYS")?.trim();

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [version, value] of Object.entries(parsed)) {
        const numeric = Number.parseInt(version, 10);
        if (Number.isFinite(numeric) && numeric > 0 && typeof value === "string") {
          keys.set(numeric, value);
        }
      }
    } catch {
      console.error("POS_ENCRYPTION_KEYS is not valid JSON; falling back.");
    }
  }

  if (keys.size === 0) {
    const fallback =
      Deno.env.get("POS_ENCRYPTION_KEY")?.trim() ||
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
    if (!fallback) {
      throw new Error(
        "POS_ENCRYPTION_KEY is required when no service-role key is available.",
      );
    }
    keys.set(current, fallback);
    if (current !== 1) keys.set(1, fallback);
  }

  return { keys, current };
}

async function encryptionKey(version: number): Promise<CryptoKey> {
  const { keys } = keyring();
  const secret = keys.get(version);
  if (!secret) {
    throw new Error(`Missing POS encryption key version ${version}.`);
  }
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/** AES-GCM at rest. Format: v<version>:<iv-b64>:<ciphertext-b64>. */
export async function encryptSecret(plain: string): Promise<string> {
  const { current } = keyring();
  const key = await encryptionKey(current);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      encoder.encode(plain),
    ),
  );
  return `v${current}:${toBase64(iv)}:${toBase64(cipher)}`;
}

export function keyVersionOf(value: string | null | undefined): number {
  if (!value) return 1;
  const match = /^v(\d+):/.exec(value);
  if (!match) return 1;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export async function decryptSecret(value: string): Promise<string> {
  const [versionToken, ivB64, cipherB64] = value.split(":");
  if (!versionToken || !ivB64 || !cipherB64) {
    throw new Error("Unsupported credential format.");
  }
  const version = Number.parseInt(versionToken.replace(/^v/, ""), 10);
  if (!Number.isFinite(version) || version <= 0) {
    throw new Error("Unsupported credential version.");
  }
  const key = await encryptionKey(version);
  // Copy decoded bytes into ArrayBuffers so the WebCrypto BufferSource types
  // remain compatible across Deno's TypeScript/lib.dom versions.
  const ivBytes = fromBase64(ivB64);
  const cipherBytes = fromBase64(cipherB64);
  const ivBuffer = new ArrayBuffer(ivBytes.byteLength);
  const cipherBuffer = new ArrayBuffer(cipherBytes.byteLength);
  new Uint8Array(ivBuffer).set(ivBytes);
  new Uint8Array(cipherBuffer).set(cipherBytes);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBuffer },
    key,
    cipherBuffer,
  );
  return new TextDecoder().decode(plain);
}
