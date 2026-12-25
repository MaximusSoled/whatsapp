import { prisma } from './prisma.js';

/**
 * Normalizes a Brazilian phone number to digits-only with country code 55.
 * Handles pasted strings like "+55 (11) 99876-5432", "011998765432", or "11998765432".
 */
export function normalizeBrPhone(raw: string): string {
  let digits = String(raw || '').replace(/@.*$/, '').replace(/\D/g, '');
  if (!digits) return '';
  // Strip single leading trunk zero (e.g. 011998887766 -> 11998887766)
  if (digits.length >= 11 && digits.startsWith('0') && !digits.startsWith('00')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  return digits;
}

/**
 * Returns both 8-digit and 9-digit mobile variants for Brazilian numbers
 * so WhatsApp/Baileys JIDs match checkout/survey phone numbers reliably.
 */
export function buildBrPhoneVariants(raw: string): string[] {
  const normalized = normalizeBrPhone(raw);
  if (!normalized) return [];
  const variants = new Set<string>([normalized]);

  if (normalized.startsWith('55') && normalized.length === 13 && normalized[4] === '9') {
    // 55 + DDD (2) + 9 + 8 digits -> also include without the extra 9
    variants.add(normalized.slice(0, 4) + normalized.slice(5));
  } else if (normalized.startsWith('55') && normalized.length === 12) {
    // 55 + DDD (2) + 8 digits -> also include with the extra 9
    variants.add(`${normalized.slice(0, 4)}9${normalized.slice(4)}`);
  }

  return Array.from(variants);
}

/**
 * Looks up an existing Contact matching any 8/9-digit Brazilian phone variant.
 */
export async function findContactByBrPhone(rawPhone: string) {
  const variants = buildBrPhoneVariants(rawPhone);
  if (variants.length === 0) return null;
  return prisma.contact.findFirst({
    where: { phone: { in: variants } },
  });
}

/**
 * Matches an incoming message text against a comma-separated list of keywords.
 * Example: triggerKey = "quero, preço, vip" matches "Qual o preço?".
 */
export function matchesKeywordList(text: string, triggerKey?: string | null): boolean {
  if (!triggerKey || !text) return false;
  const normalizedText = text.trim().toLowerCase();
  if (!normalizedText) return false;

  const keywords = triggerKey
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  if (keywords.length === 0) return false;
  return keywords.some((kw) => normalizedText.includes(kw));
}
