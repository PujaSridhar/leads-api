export type FieldError = { field: string; message: string };

/** An error we expect and want to show the caller, with an HTTP status and a stable code. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: FieldError[] | Record<string, unknown>,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: FieldError[]) =>
  new ApiError(400, "validation_error", message, details);

export const notFound = (message = "Lead not found") => new ApiError(404, "not_found", message);
