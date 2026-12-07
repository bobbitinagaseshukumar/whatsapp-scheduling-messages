// AUTO-SYNCED FROM backend/src/shared/messaging/ — DO NOT EDIT DIRECTLY.

/**
 * Pure Web Crypto API AES-256-GCM cipher for WhatsApp Business tokens.
 * Bit-for-bit interoperable with Node `WhatsAppTokenCipher` (`tokenCrypto.ts`)
 * using AAD binding `whatsapp_token:${keyVersion}:${userId}:${connectionId}`.
 *
 * Works natively in both Deno (Supabase Edge Functions) and Node.js (>= 20).
 */

export interface WebEncryptedTokenEnvelope {
  ciphertextBase64: string;
  ivBase64: string;
  authTagBase64: string;
  keyVersion: string;
}

export interface WebTokenBinding {
  userId: string;
  connectionId: string;
}

type SubtleCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;

const EXPECTED_KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

function decodeBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const normalized = base64.replace(/\s+/g, '');
  const binary = atob(normalized);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function decodeAes256KeyBytes(rawKey: string): Uint8Array<ArrayBuffer> {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const out = new Uint8Array(new ArrayBuffer(EXPECTED_KEY_BYTES));
    for (let i = 0; i < EXPECTED_KEY_BYTES; i++) {
      out[i] = Number.parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  try {
    const decoded = decodeBase64ToBytes(trimmed);
    if (decoded.length === EXPECTED_KEY_BYTES && trimmed.length >= 43) {
      return decoded;
    }
  } catch {
    // Fall through to explicit validation error
  }

  throw new Error(
    'Encryption key must be a 32-byte key encoded as 64 hexadecimal characters or base64.',
  );
}

export function parsePreviousEncryptionKeysRaw(
  rawValue?: string,
): Map<string, Uint8Array<ArrayBuffer>> {
  const keyMap = new Map<string, Uint8Array<ArrayBuffer>>();
  if (!rawValue || rawValue.trim().length === 0) {
    return keyMap;
  }

  const trimmed = rawValue.trim();
  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    for (const [version, keyStr] of Object.entries(parsed)) {
      if (!version || typeof keyStr !== 'string') {
        throw new Error('WHATSAPP_TOKEN_PREVIOUS_KEYS JSON values must map version names to keys.');
      }
      keyMap.set(version, decodeAes256KeyBytes(keyStr));
    }
    return keyMap;
  }

  for (const pair of trimmed.split(',')) {
    const cleanPair = pair.trim();
    if (!cleanPair) continue;
    const colonIdx = cleanPair.indexOf(':');
    if (colonIdx <= 0) {
      throw new Error(
        'WHATSAPP_TOKEN_PREVIOUS_KEYS entries must follow version:key format or JSON object format.',
      );
    }
    const version = cleanPair.slice(0, colonIdx).trim();
    const keyVal = cleanPair.slice(colonIdx + 1).trim();
    if (!version || !keyVal) {
      throw new Error('Empty key version or key in WHATSAPP_TOKEN_PREVIOUS_KEYS.');
    }
    keyMap.set(version, decodeAes256KeyBytes(keyVal));
  }

  return keyMap;
}

export class WebCryptoTokenCipher {
  private readonly primaryKeyVersion: string;
  private readonly rawKeysByVersion: Map<string, Uint8Array<ArrayBuffer>>;
  private readonly importedKeyCache = new Map<string, Promise<SubtleCryptoKey>>();

  constructor(config: {
    encryptionKey?: string;
    encryptionKeyVersion?: string;
    previousKeys?: string;
  }) {
    this.primaryKeyVersion = config.encryptionKeyVersion?.trim() || 'v1';
    this.rawKeysByVersion = new Map<string, Uint8Array<ArrayBuffer>>();

    if (config.previousKeys) {
      const legacy = parsePreviousEncryptionKeysRaw(config.previousKeys);
      for (const [ver, bytes] of legacy.entries()) {
        this.rawKeysByVersion.set(ver, bytes);
      }
    }

    if (config.encryptionKey) {
      this.rawKeysByVersion.set(this.primaryKeyVersion, decodeAes256KeyBytes(config.encryptionKey));
    }
  }

  isConfigured(): boolean {
    return this.rawKeysByVersion.has(this.primaryKeyVersion);
  }

  private buildAadBytes(binding: WebTokenBinding, keyVersion: string): Uint8Array<ArrayBuffer> {
    const encoded = new TextEncoder().encode(
      `whatsapp_token:${keyVersion}:${binding.userId}:${binding.connectionId}`,
    );
    const out = new Uint8Array(new ArrayBuffer(encoded.byteLength));
    out.set(encoded);
    return out;
  }

  private getCryptoKey(keyVersion: string, usage: 'encrypt' | 'decrypt'): Promise<SubtleCryptoKey> {
    const cacheKey = `${usage}:${keyVersion}`;
    const cached = this.importedKeyCache.get(cacheKey);
    if (cached) return cached;

    const raw = this.rawKeysByVersion.get(keyVersion);
    if (!raw) {
      throw new Error(`WhatsApp token encryption key (${keyVersion}) is not configured.`);
    }

    const promise = globalThis.crypto.subtle.importKey(
      'raw',
      raw,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage],
    );
    this.importedKeyCache.set(cacheKey, promise);
    return promise;
  }

  async encryptToken(
    plaintextToken: string,
    binding: WebTokenBinding,
  ): Promise<WebEncryptedTokenEnvelope> {
    if (!this.isConfigured()) {
      throw new Error('WhatsApp token encryption key is not configured.');
    }
    if (!plaintextToken || plaintextToken.trim().length === 0) {
      throw new Error('Cannot encrypt an empty access token');
    }

    const iv = new Uint8Array(new ArrayBuffer(IV_BYTES));
    globalThis.crypto.getRandomValues(iv);
    const key = await this.getCryptoKey(this.primaryKeyVersion, 'encrypt');
    const aad = this.buildAadBytes(binding, this.primaryKeyVersion);
    const plainBytes = new TextEncoder().encode(plaintextToken);

    const sealedBuffer = await globalThis.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad,
        tagLength: TAG_BYTES * 8,
      },
      key,
      plainBytes,
    );

    const sealed = new Uint8Array(sealedBuffer);
    const ciphertext = sealed.slice(0, sealed.length - TAG_BYTES);
    const authTag = sealed.slice(sealed.length - TAG_BYTES);

    return {
      ciphertextBase64: encodeBytesToBase64(ciphertext),
      ivBase64: encodeBytesToBase64(iv),
      authTagBase64: encodeBytesToBase64(authTag),
      keyVersion: this.primaryKeyVersion,
    };
  }

  async decryptToken(
    envelope: WebEncryptedTokenEnvelope,
    binding: WebTokenBinding,
  ): Promise<string> {
    const key = await this.getCryptoKey(envelope.keyVersion, 'decrypt');
    const iv = decodeBase64ToBytes(envelope.ivBase64);
    const ciphertext = decodeBase64ToBytes(envelope.ciphertextBase64);
    const authTag = decodeBase64ToBytes(envelope.authTagBase64);

    if (iv.length !== IV_BYTES || authTag.length !== TAG_BYTES) {
      throw new Error('Invalid encrypted token envelope lengths.');
    }

    const combined = new Uint8Array(new ArrayBuffer(ciphertext.length + authTag.length));
    combined.set(ciphertext, 0);
    combined.set(authTag, ciphertext.length);

    const aad = this.buildAadBytes(binding, envelope.keyVersion);
    const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad,
        tagLength: TAG_BYTES * 8,
      },
      key,
      combined,
    );

    return new TextDecoder().decode(decryptedBuffer);
  }
}
