import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const SECRET_KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 'v2';
const ALGORITHM = 'aes-256-gcm';

/**
 * 팀 슬랙 봇 토큰과 카드번호를 DB에 넣기 전에 암호화한다. 형식: v2:<iv>:<tag>:<ciphertext> (base64)
 * owner(토큰은 팀 ID, 카드번호는 사용자 ID)를 암호문에 묶는다(AAD). 다른 행에 옮겨 붙인 암호문은 풀리지 않는다.
 */
export interface SecretBox {
  encrypt(plaintext: string, owner: string): string;
  /** 형식이 다르거나, 키나 owner가 다르거나, 값이 조금이라도 바뀌었으면 던진다. */
  decrypt(stored: string, owner: string): string;
}

export function createSecretBox(key: Buffer): SecretBox {
  if (key.length !== SECRET_KEY_BYTES) {
    throw new Error(`Welfare secret key must be ${SECRET_KEY_BYTES} bytes`);
  }
  return {
    encrypt(plaintext, owner) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv);
      cipher.setAAD(Buffer.from(owner, 'utf8'));
      const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      return [VERSION, iv, cipher.getAuthTag(), ciphertext]
        .map((part) => (typeof part === 'string' ? part : part.toString('base64')))
        .join(':');
    },

    decrypt(stored, owner) {
      const [version, iv, tag, ciphertext, ...rest] = stored.split(':');
      if (version !== VERSION || !iv || !tag || ciphertext === undefined || rest.length > 0) {
        throw new Error('Unreadable welfare secret');
      }
      const ivBytes = Buffer.from(iv, 'base64');
      const tagBytes = Buffer.from(tag, 'base64');
      if (ivBytes.length !== IV_BYTES || tagBytes.length !== TAG_BYTES) {
        throw new Error('Unreadable welfare secret');
      }
      const decipher = createDecipheriv(ALGORITHM, key, ivBytes);
      decipher.setAAD(Buffer.from(owner, 'utf8'));
      decipher.setAuthTag(tagBytes);
      return Buffer.concat([
        decipher.update(Buffer.from(ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
    },
  };
}
