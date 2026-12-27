import crypto from 'node:crypto';

export interface StoredPollContext {
  messageId?: string;
  messageSecret?: string;
  creatorJid?: string;
  choices: string[];
}

export interface DecryptPollVoteInput {
  encPayload: Buffer;
  encIv: Buffer;
  messageSecret: Buffer;
  pollMsgId: string;
  pollCreatorCandidates: string[];
  voterCandidates: string[];
  choices: string[];
}

export interface DecryptPollVoteResult {
  matchedChoice: string;
  pollCreatorJid: string;
  voterJid: string;
}

/**
 * Strips WhatsApp multi-device suffix (e.g. `5511999999999:12@s.whatsapp.net` -> `5511999999999@s.whatsapp.net`,
 * `86328926560256:77@lid` -> `86328926560256@lid`) preserving the server domain.
 */
export function normalizeJidForCrypto(jid?: string | null): string {
  const clean = String(jid || '').trim();
  if (!clean || !clean.includes('@')) return clean;
  const [userPart, server] = clean.split('@');
  const bareUser = userPart.split(':')[0];
  return `${bareUser}@${server}`;
}

/**
 * Converts base64 strings, Buffers, Uint8Arrays, number arrays, or protobuf JSON byte maps
 * (`{"0": 12, "1": 34, ...}`) into a Buffer.
 */
export function toByteBuffer(value: unknown): Buffer | null {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value.length > 0 ? value : null;
  if (value instanceof Uint8Array) return value.length > 0 ? Buffer.from(value) : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      const buf = Buffer.from(trimmed, 'base64');
      return buf.length > 0 ? buf : null;
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) {
    const nums = value.map((v) => Number(v));
    if (nums.length > 0 && nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return Buffer.from(nums);
    }
    return null;
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (rec.type === 'Buffer' && Array.isArray(rec.data)) {
      return toByteBuffer(rec.data);
    }
    const keys = Object.keys(rec)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => Number(a) - Number(b));
    if (keys.length === 0) return null;
    const bytes: number[] = [];
    for (let i = 0; i < keys.length; i++) {
      if (Number(keys[i]) !== i) return null;
      const n = Number(rec[keys[i]]);
      if (!Number.isInteger(n) || n < 0 || n > 255) return null;
      bytes.push(n);
    }
    return bytes.length > 0 ? Buffer.from(bytes) : null;
  }
  return null;
}

/**
 * Extracts the 32-byte `messageContextInfo.messageSecret` from Evolution API v2 / Baileys
 * sendPoll response objects and returns it as base64.
 */
export function extractPollSecretBase64(response: unknown): string | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const root = response as Record<string, unknown>;
  const msg = (root.message && typeof root.message === 'object'
    ? root.message
    : undefined) as Record<string, unknown> | undefined;
  const ctxInfo = (msg?.messageContextInfo && typeof msg.messageContextInfo === 'object'
    ? msg.messageContextInfo
    : root.messageContextInfo && typeof root.messageContextInfo === 'object'
      ? root.messageContextInfo
      : undefined) as Record<string, unknown> | undefined;

  const rawSecret = ctxInfo?.messageSecret;
  const buf = toByteBuffer(rawSecret);
  if (!buf || buf.length !== 32) return undefined;
  return buf.toString('base64');
}

function readVarint(buf: Buffer, offset: number): { value: number; nextOffset: number } | null {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length && shift <= 35) {
    const byte = buf[pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, nextOffset: pos };
    }
    shift += 7;
  }
  return null;
}

/**
 * Decodes `PollVoteMessage` protobuf: repeated bytes `selected_options = 1` (wire type 2 -> tag 0x0a).
 */
export function parsePollVoteOptionHashes(plaintext: Buffer): Buffer[] {
  const hashes: Buffer[] = [];
  let offset = 0;
  while (offset < plaintext.length) {
    const tagRes = readVarint(plaintext, offset);
    if (!tagRes) break;
    const fieldNumber = tagRes.value >>> 3;
    const wireType = tagRes.value & 0x07;
    offset = tagRes.nextOffset;

    if (wireType === 2) {
      const lenRes = readVarint(plaintext, offset);
      if (!lenRes) break;
      offset = lenRes.nextOffset;
      if (offset + lenRes.value > plaintext.length) break;
      const chunk = plaintext.subarray(offset, offset + lenRes.value);
      if (fieldNumber === 1 && chunk.length === 32) {
        hashes.push(Buffer.from(chunk));
      }
      offset += lenRes.value;
    } else if (wireType === 0) {
      const skip = readVarint(plaintext, offset);
      if (!skip) break;
      offset = skip.nextOffset;
    } else if (wireType === 1) {
      offset += 8;
    } else if (wireType === 5) {
      offset += 4;
    } else {
      break;
    }
  }
  return hashes;
}

function derivePollVoteKey(
  messageSecret: Buffer,
  pollMsgId: string,
  pollCreatorJid: string,
  voterJid: string,
): { key: Buffer; aad: Buffer } {
  const info = Buffer.concat([
    Buffer.from(pollMsgId, 'utf8'),
    Buffer.from(pollCreatorJid, 'utf8'),
    Buffer.from(voterJid, 'utf8'),
    Buffer.from('Poll Vote', 'utf8'),
  ]);
  const derived = crypto.hkdfSync('sha256', messageSecret, Buffer.alloc(32), info, 32);
  const aad = Buffer.from(`${pollMsgId}\x00${voterJid}`, 'utf8');
  return { key: Buffer.from(derived), aad };
}

/**
 * Helper used in unit tests to produce a real WhatsApp-format encrypted PollVoteMessage.
 */
export function encryptPollVoteForTest(params: {
  selectedOption: string;
  messageSecret: Buffer;
  pollMsgId: string;
  pollCreatorJid: string;
  voterJid: string;
  iv?: Buffer;
}): { encPayload: Buffer; encIv: Buffer } {
  const hash = crypto.createHash('sha256').update(params.selectedOption, 'utf8').digest();
  // Protobuf: tag 0x0a (field 1, length-delimited), len 0x20 (32 bytes), hash
  const plaintext = Buffer.concat([Buffer.from([0x0a, 0x20]), hash]);
  const creator = normalizeJidForCrypto(params.pollCreatorJid);
  const voter = normalizeJidForCrypto(params.voterJid);
  const { key, aad } = derivePollVoteKey(params.messageSecret, params.pollMsgId, creator, voter);
  const iv = params.iv || crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { encPayload: Buffer.concat([ct, tag]), encIv: iv };
}

export interface DecryptPollVoteDiagnostics {
  status: 'ok' | 'gcm_auth_failed' | 'hash_mismatch' | 'invalid_input';
  result: DecryptPollVoteResult | null;
  plaintextLen?: number;
  hashesCount?: number;
  pairsTried?: number;
}

/**
 * Decrypts a WhatsApp Baileys/Evolution v2 encrypted poll vote across all normalized
 * PN/LID JID candidate pairs (mitigating Baileys #2342 LID/PN mismatch in 1x1 chats).
 * Distinguishes GCM auth failure vs unmatched option hash without leaking secrets (NO-07/NO-10).
 */
export function decryptPollVoteWithDiagnostics(
  input: DecryptPollVoteInput,
): DecryptPollVoteDiagnostics {
  if (
    input.encIv.length !== 12 ||
    input.encPayload.length <= 16 ||
    input.messageSecret.length !== 32 ||
    !input.pollMsgId ||
    input.choices.length === 0
  ) {
    return { status: 'invalid_input', result: null };
  }

  const creators = Array.from(
    new Set(input.pollCreatorCandidates.map(normalizeJidForCrypto).filter((j) => j.includes('@'))),
  );
  const voters = Array.from(
    new Set(input.voterCandidates.map(normalizeJidForCrypto).filter((j) => j.includes('@'))),
  );
  if (creators.length === 0 || voters.length === 0) {
    return { status: 'invalid_input', result: null };
  }

  const choiceByHash = new Map<string, string>();
  for (const choice of input.choices) {
    const clean = String(choice || '').trim();
    if (!clean) continue;
    const hex = crypto.createHash('sha256').update(clean, 'utf8').digest('hex');
    choiceByHash.set(hex, clean);
  }

  const ciphertext = input.encPayload.subarray(0, input.encPayload.length - 16);
  const authTag = input.encPayload.subarray(input.encPayload.length - 16);

  let pairsTried = 0;
  for (const pollCreatorJid of creators) {
    for (const voterJid of voters) {
      pairsTried++;
      try {
        const { key, aad } = derivePollVoteKey(
          input.messageSecret,
          input.pollMsgId,
          pollCreatorJid,
          voterJid,
        );
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, input.encIv);
        decipher.setAAD(aad);
        decipher.setAuthTag(authTag);
        const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
        const hashes = parsePollVoteOptionHashes(plaintext);
        for (const h of hashes) {
          const matched = choiceByHash.get(h.toString('hex'));
          if (matched) {
            return {
              status: 'ok',
              result: { matchedChoice: matched, pollCreatorJid, voterJid },
              plaintextLen: plaintext.length,
              hashesCount: hashes.length,
              pairsTried,
            };
          }
        }
        return {
          status: 'hash_mismatch',
          result: null,
          plaintextLen: plaintext.length,
          hashesCount: hashes.length,
          pairsTried,
        };
      } catch {
        // Auth tag mismatch for this JID pair; try next PN/LID combination
      }
    }
  }

  return { status: 'gcm_auth_failed', result: null, pairsTried };
}

export function decryptPollVoteOption(input: DecryptPollVoteInput): DecryptPollVoteResult | null {
  return decryptPollVoteWithDiagnostics(input).result;
}
