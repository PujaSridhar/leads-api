/**
 * Opaque pagination cursor. Today it's just the last id on the page, base64url-encoded,
 * so callers treat it as a token and we can change what's inside without breaking them.
 */
export function encodeCursor(lastId: number): string {
  return Buffer.from(`id:${lastId}`, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): number | null {
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    const match = /^id:([1-9]\d{0,15})$/.exec(decoded);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}
