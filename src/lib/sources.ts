export const SOURCES = ["website", "instagram", "facebook", "phone", "referral"] as const;
export type Source = (typeof SOURCES)[number];

export const isSource = (value: unknown): value is Source =>
  typeof value === "string" && (SOURCES as readonly string[]).includes(value);
