export type BudgetResult = { ok: true; value: number | null } | { ok: false; message: string };

const MAX_BUDGET = 1_000_000_000_000; // fits numeric(14,2)

/**
 * Budget is a number in CAD. Ad tools and forms often send it as text, so we accept
 * "$750,000", "750000", "750k", "1.2M" or "CAD 900,000" and store a plain number.
 * Anything we can't read with confidence (a range, "flexible") is rejected with a
 * clear message rather than guessed at.
 */
export function parseBudget(input: unknown): BudgetResult {
  if (input === undefined || input === null) return { ok: true, value: null };

  let value: number;
  if (typeof input === "number") {
    value = input;
  } else if (typeof input === "string") {
    const cleaned = input
      .trim()
      .replace(/^(?:ca\$|cad|c\$|\$)\s*/i, "")
      .replace(/\s*(?:cad)$/i, "")
      .replace(/[,\s]/g, "");
    if (cleaned === "") return { ok: true, value: null };

    const match = /^(\d+(?:\.\d+)?)([km])?$/i.exec(cleaned);
    if (!match) {
      return { ok: false, message: 'budget must be a single number in CAD, e.g. 750000 or "$750,000"' };
    }
    const multiplier = match[2] ? (match[2].toLowerCase() === "k" ? 1_000 : 1_000_000) : 1;
    value = Number(match[1]) * multiplier;
  } else {
    return { ok: false, message: "budget must be a number in CAD" };
  }

  if (!Number.isFinite(value) || value < 0) {
    return { ok: false, message: "budget must be zero or more" };
  }
  if (value > MAX_BUDGET) {
    return { ok: false, message: "budget is too large" };
  }
  return { ok: true, value: Math.round(value * 100) / 100 };
}
