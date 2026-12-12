import { CLOTHING_SIZES, priceRangeSchema, SKIN_TYPES, type PreferenceField, type PriceRange } from "./memoryTypes.ts";

export function normalizeBudget(min?: number, max?: number): { ok: true; value: PriceRange } | { ok: false; reason: string } {
  const parsed = priceRangeSchema.safeParse({ min, max, currency: "INR" });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, reason: "budget needs a min and/or max in INR (0 to 10,000,000), with min <= max" };
}

const UNCERTAIN = /\b(maybe|perhaps|probably|i think|i guess|not sure|might be|unsure|possibly|unknown|n\/a)\b/i;
const SECRET =
  /(password|passcode|token|secret|bearer|api[_ -]?key|cvv|cvc|iban|\b(?:\d[ -]?){13,19}\b|eyJ[\w-]{10,})/i;

export type NormalizeResult = { ok: true; value: string } | { ok: false; reason: string };

/** Validates and normalizes one explicitly stated value. Never guesses. */
export function normalizeValue(field: PreferenceField, raw: string): NormalizeResult {
  const value = raw.trim().replace(/\s+/g, " ");
  if (!value) return { ok: false, reason: "empty value" };
  if (value.length > 60) return { ok: false, reason: "value too long" };
  if (UNCERTAIN.test(value)) return { ok: false, reason: "uncertain value; only explicit statements are stored" };
  if (SECRET.test(value)) return { ok: false, reason: "sensitive data is never stored" };
  if (field === "skinType") {
    const v = value.toLowerCase();
    if (!(SKIN_TYPES as readonly string[]).includes(v))
      return { ok: false, reason: `skinType must be one of: ${SKIN_TYPES.join(", ")}` };
    return { ok: true, value: v };
  }
  if (field === "clothingSize") {
    const size = value.toUpperCase();
    if (!(CLOTHING_SIZES as readonly string[]).includes(size))
      return { ok: false, reason: `clothingSize must be one of: ${CLOTHING_SIZES.join(", ")}` };
    return { ok: true, value: size };
  }
  return { ok: true, value: value.toLowerCase() };
}

/** Case-insensitive de-duplicating append. */
export function addUnique(list: readonly string[], value: string): string[] {
  const key = value.toLowerCase();
  return list.some((v) => v.toLowerCase() === key) ? [...list] : [...list, value];
}
