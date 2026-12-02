export type PhoneResult = { ok: true; e164: string } | { ok: false; message: string };

const EXTENSION = /\s*(?:,|;|ext\.?|extension|x|#)\s*\d{1,6}\s*$/i;

/**
 * Turns the many ways people type a Canadian number into one form: +1XXXXXXXXXX (E.164).
 *
 *   "(416) 555-0199", "416.555.0199", "+1 416 555 0199", "1-416-555-0199", 4165550199
 *   all become "+14165550199". An extension ("ext 22", "x22") is dropped for matching;
 *   the raw input is stored separately so nobody loses it.
 *
 * Canada is part of the North American Numbering Plan, so a valid number is
 * +1, a 3-digit area code and a 7-digit local number, where neither the area code
 * nor the exchange starts with 0 or 1. I deliberately don't check a fixed list of
 * Canadian area codes: new ones are added every few years, and a stale list would
 * silently reject real leads.
 */
export function normalizePhone(input: unknown): PhoneResult {
  if (typeof input === "number" && Number.isInteger(input)) input = String(input);
  if (typeof input !== "string" || input.trim() === "") {
    return { ok: false, message: "phone is required" };
  }

  const withoutExt = input.trim().replace(EXTENSION, "");
  if (/[a-z]/i.test(withoutExt)) {
    return { ok: false, message: "phone must be digits, e.g. (416) 555-0199" };
  }

  const hasPlus = withoutExt.startsWith("+");
  let digits = withoutExt.replace(/\D/g, "");

  if (hasPlus && !digits.startsWith("1")) {
    return { ok: false, message: "phone must be a Canadian number (+1)" };
  }
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) {
    return { ok: false, message: "phone must have 10 digits, e.g. (416) 555-0199" };
  }

  const area = digits.slice(0, 3);
  const exchange = digits.slice(3, 6);
  if (!/^[2-9]/.test(area) || area.endsWith("11")) {
    return { ok: false, message: `phone has an invalid area code (${area})` };
  }
  if (!/^[2-9]/.test(exchange)) {
    return { ok: false, message: "phone is not a valid North American number" };
  }

  return { ok: true, e164: `+1${digits}` };
}
