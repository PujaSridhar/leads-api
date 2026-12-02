import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError } from "./errors";

const sha256 = (value: string) => createHash("sha256").update(value).digest();

function configuredKeys(): Buffer[] {
  return (process.env.API_KEYS ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean)
    .map(sha256);
}

/**
 * Every request must carry a valid key in the `x-api-key` header.
 * Keys are compared as SHA-256 digests with a constant-time check, so response
 * timing doesn't reveal how much of a guessed key was right.
 * A missing key and a wrong key get the same answer on purpose.
 */
export function requireApiKey(req: Request): void {
  const presented = req.headers.get("x-api-key")?.trim();
  const keys = configuredKeys();

  if (keys.length === 0) {
    // Fail closed: a deploy with no keys configured must not become an open API.
    throw new ApiError(503, "not_configured", "The API is not configured yet.");
  }
  if (!presented) {
    throw new ApiError(401, "unauthorized", "Missing or invalid API key. Send it in the x-api-key header.");
  }

  const digest = sha256(presented);
  const ok = keys.some((k) => timingSafeEqual(k, digest));
  if (!ok) {
    throw new ApiError(401, "unauthorized", "Missing or invalid API key. Send it in the x-api-key header.");
  }
}
