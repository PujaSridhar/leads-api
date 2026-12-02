import { ApiError } from "./errors";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...headers } });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    const error: Record<string, unknown> = { code: err.code, message: err.message };
    if (err.details) error.details = err.details;
    return json({ error }, err.status);
  }
  // Anything unexpected: log it for us, but never leak internals (SQL, stack traces) to the caller.
  console.error(err);
  return json({ error: { code: "internal_error", message: "Something went wrong on our side. Please try again." } }, 500);
}

/** Wraps a route handler so every thrown error becomes a consistent JSON error response. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

const MAX_BODY_BYTES = 64 * 1024;

/**
 * Reads a request body as a plain object. Accepts JSON (apps, ad tools) and
 * form posts (plain HTML website forms), since both are realistic lead sources.
 */
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new ApiError(413, "payload_too_large", "Request body is too large.");
  }

  if (type.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  if (type && !type.includes("application/json")) {
    throw new ApiError(415, "unsupported_media_type", "Send the body as application/json or a form post.");
  }
  if (text.trim() === "") {
    throw new ApiError(400, "invalid_json", "Request body is empty. Send a JSON object.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "Request body is not valid JSON.");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "invalid_json", "Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}
