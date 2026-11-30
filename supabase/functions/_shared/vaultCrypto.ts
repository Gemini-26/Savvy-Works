// Encryption for the Credential Vault (AES-256-GCM, Web Crypto).
//
// The key is the edge function secret CREDENTIAL_VAULT_KEY: 32 random bytes,
// base64. It never goes into the database, so the stored text is useless
// without it. Losing the key makes every saved password unreadable, so keep a
// copy somewhere safe (a password manager) when it is created.
//
// Stored format: "v1:<iv base64>:<ciphertext base64>". The row's id is used as
// "additional data", so a ciphertext copied onto another row will not decrypt.

const enc = new TextEncoder()
const dec = new TextDecoder()

let cachedKey: CryptoKey | null = null

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

export function vaultKeyConfigured(): boolean {
  return !!Deno.env.get('CREDENTIAL_VAULT_KEY')
}

async function vaultKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey
  const raw = Deno.env.get('CREDENTIAL_VAULT_KEY')
  if (!raw) throw new Error('The Credential Vault key (CREDENTIAL_VAULT_KEY) is not set on the server.')
  const bytes = b64ToBytes(raw.trim())
  if (bytes.length !== 32) throw new Error('CREDENTIAL_VAULT_KEY must be 32 bytes, base64-encoded.')
  cachedKey = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
  return cachedKey
}

export async function encryptSecret(plain: string, boundTo: string): Promise<string> {
  const key = await vaultKey()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(boundTo) },
    key,
    enc.encode(plain),
  )
  return `v1:${bytesToB64(iv)}:${bytesToB64(new Uint8Array(ct))}`
}

export async function decryptSecret(stored: string, boundTo: string): Promise<string> {
  const [version, ivB64, ctB64] = stored.split(':')
  if (version !== 'v1' || !ivB64 || !ctB64) throw new Error('Unknown vault format')
  const key = await vaultKey()
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(ivB64), additionalData: enc.encode(boundTo) },
    key,
    b64ToBytes(ctB64),
  )
  return dec.decode(plain)
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(text))
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('')
}

export function randomToken(): string {
  return bytesToB64(crypto.getRandomValues(new Uint8Array(32)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
