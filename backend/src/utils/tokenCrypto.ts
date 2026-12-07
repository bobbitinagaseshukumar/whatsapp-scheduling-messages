import crypto from 'node:crypto';
import { env, type EnvConfig } from '../config/env';
import { IntegrationNotConfiguredError } from './appError';

export interface EncryptedTokenEnvelope {
  ciphertextBase64: string;
  ivBase64: string;
  authTagBase64: string;
  keyVersion: string;
}

export interface TokenEncryptionBinding {
  userId: string;
  connectionId: string;
}

const AES_ALGORITHM = 'aes-256-gcm';
const EXPECTED_KEY_BYTES = 32;
const IV_BYTES = 12;

export function decodeAes256Key(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  const base64Buf = Buffer.from(trimmed, 'base64');
  if (base64Buf.length === EXPECTED_KEY_BYTES && trimmed.length >= 43) {
    return base64Buf;
  }

  throw new Error(
    'Encryption key must be a 32-byte key encoded as 64 hexadecimal characters or base64.',
  );
}

export function parsePreviousTokenEncryptionKeys(rawValue?: string): Map<string, Buffer> {
  const keyMap = new Map<string, Buffer>();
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
      keyMap.set(version, decodeAes256Key(keyStr));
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
    keyMap.set(version, decodeAes256Key(keyVal));
  }

  return keyMap;
}

export class WhatsAppTokenCipher {
  private readonly primaryKeyVersion: string;
  private readonly primaryKey: Buffer | null;
  private readonly keysByVersion: Map<string, Buffer>;

  constructor(
    config: Pick<
      EnvConfig,
      | 'WHATSAPP_TOKEN_ENCRYPTION_KEY'
      | 'WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION'
      | 'WHATSAPP_TOKEN_PREVIOUS_KEYS'
    > = env,
  ) {
    this.primaryKeyVersion = config.WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION || 'v1';
    this.keysByVersion = new Map<string, Buffer>();

    if (config.WHATSAPP_TOKEN_PREVIOUS_KEYS) {
      const legacyKeys = parsePreviousTokenEncryptionKeys(config.WHATSAPP_TOKEN_PREVIOUS_KEYS);
      for (const [version, buf] of legacyKeys.entries()) {
        this.keysByVersion.set(version, buf);
      }
    }

    if (config.WHATSAPP_TOKEN_ENCRYPTION_KEY) {
      this.primaryKey = decodeAes256Key(config.WHATSAPP_TOKEN_ENCRYPTION_KEY);
      this.keysByVersion.set(this.primaryKeyVersion, this.primaryKey);
    } else {
      this.primaryKey = null;
    }
  }

  isConfigured(): boolean {
    return this.primaryKey !== null;
  }

  getActiveKeyVersion(): string {
    return this.primaryKeyVersion;
  }

  private buildAad(binding: TokenEncryptionBinding, keyVersion: string): Buffer {
    return Buffer.from(
      `whatsapp_token:${keyVersion}:${binding.userId}:${binding.connectionId}`,
      'utf8',
    );
  }

  encryptToken(plaintextToken: string, binding: TokenEncryptionBinding): EncryptedTokenEnvelope {
    if (!this.primaryKey) {
      throw new IntegrationNotConfiguredError('WhatsApp token encryption key');
    }

    if (!plaintextToken || plaintextToken.trim().length === 0) {
      throw new Error('Cannot encrypt an empty access token');
    }

    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(AES_ALGORITHM, this.primaryKey, iv);
    cipher.setAAD(this.buildAad(binding, this.primaryKeyVersion));

    const encrypted = Buffer.concat([cipher.update(plaintextToken, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      ciphertextBase64: encrypted.toString('base64'),
      ivBase64: iv.toString('base64'),
      authTagBase64: authTag.toString('base64'),
      keyVersion: this.primaryKeyVersion,
    };
  }

  decryptToken(envelope: EncryptedTokenEnvelope, binding: TokenEncryptionBinding): string {
    const decryptionKey = this.keysByVersion.get(envelope.keyVersion);
    if (!decryptionKey) {
      throw new IntegrationNotConfiguredError(
        `WhatsApp token encryption key (${envelope.keyVersion})`,
      );
    }

    const iv = Buffer.from(envelope.ivBase64, 'base64');
    const authTag = Buffer.from(envelope.authTagBase64, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertextBase64, 'base64');

    const decipher = crypto.createDecipheriv(AES_ALGORITHM, decryptionKey, iv);
    decipher.setAAD(this.buildAad(binding, envelope.keyVersion));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  }

  needsRotation(keyVersion: string): boolean {
    return this.primaryKey !== null && keyVersion !== this.primaryKeyVersion;
  }
}

export function validateWhatsAppTokenEncryptionStartup(config: EnvConfig = env): void {
  if (config.WHATSAPP_TOKEN_ENCRYPTION_KEY) {
    decodeAes256Key(config.WHATSAPP_TOKEN_ENCRYPTION_KEY);
  } else if (config.NODE_ENV === 'production') {
    throw new Error('WHATSAPP_TOKEN_ENCRYPTION_KEY is required at startup in production.');
  }

  if (config.WHATSAPP_TOKEN_PREVIOUS_KEYS) {
    parsePreviousTokenEncryptionKeys(config.WHATSAPP_TOKEN_PREVIOUS_KEYS);
  }
}

export const defaultWhatsAppTokenCipher = new WhatsAppTokenCipher();
