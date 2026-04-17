/**
 * crypto.js
 * AES-256-GCM encryption for settings data.
 *
 * An auto-generated key is stored separately in chrome.storage.local.
 * All public methods return Promises.
 *
 * Usage:
 *   FioriCrypto.encryptSettings(jsonString)  → Promise<string>   (base64 blob)
 *   FioriCrypto.decryptSettings(base64Blob)  → Promise<string>   (original JSON)
 */

const STORAGE_KEY_NAME = 'fiori_enc_key';
const KEY_ALGO = { name: 'AES-GCM', length: 256 };

/* ── Key management ───────────────────────────────── */

/**
 * Return the CryptoKey, generating + persisting one if none exists yet.
 */
async function getOrCreateKey() {
  const result = await chrome.storage.local.get(STORAGE_KEY_NAME);
  const jwk = result[STORAGE_KEY_NAME];
  if (jwk) {
    return crypto.subtle.importKey('jwk', jwk, KEY_ALGO, true, ['encrypt', 'decrypt']);
  }
  // First run – generate a new key
  const key = await crypto.subtle.generateKey(KEY_ALGO, true, ['encrypt', 'decrypt']);
  const exported = await crypto.subtle.exportKey('jwk', key);
  await chrome.storage.local.set({ [STORAGE_KEY_NAME]: exported });
  return key;
}

/* ── Helpers ──────────────────────────────────────── */

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/* ── Public API ───────────────────────────────────── */

/**
 * Encrypt a plaintext JSON string.
 * Returns a base64 string in the format:  ENC::<iv_base64>::<ciphertext_base64>
 */
async function encryptSettings(plaintext) {
  const key = await getOrCreateKey();
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 96-bit IV for GCM
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return 'ENC::' + arrayBufferToBase64(iv.buffer) + '::' + arrayBufferToBase64(cipherBuf);
}

/**
 * Decrypt an ENC::-prefixed blob back to the original JSON string.
 */
async function decryptSettings(blob) {
  const parts = blob.split('::');
  if (parts.length !== 3 || parts[0] !== 'ENC') {
    throw new Error('Invalid encrypted format');
  }
  const iv = new Uint8Array(base64ToArrayBuffer(parts[1]));
  const cipherBuf = base64ToArrayBuffer(parts[2]);

  const key = await getOrCreateKey();
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBuf);
  return new TextDecoder().decode(plainBuf);
}

export const FioriCrypto = {
  encryptSettings,
  decryptSettings,
};
