export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const unauthorized = (message = "Sign in to continue.") =>
  new AppError(401, "UNAUTHENTICATED", message);

export const forbidden = (message = "You do not have access to this action.") =>
  new AppError(403, "FORBIDDEN", message);

export const notFound = (message = "The requested item was not found.") =>
  new AppError(404, "NOT_FOUND", message);

export const conflict = (message: string, details?: unknown) =>
  new AppError(409, "CONFLICT", message, details);

export const invalid = (message: string, details?: unknown) =>
  new AppError(422, "INVALID", message, details);

export const throttled = (message = "Too many attempts. Try again later.") =>
  new AppError(429, "THROTTLED", message);

export function toErrorBody(error: unknown, requestId: string) {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: { error: { code: error.code, message: error.message, details: error.details, requestId } },
    };
  }
  return {
    status: 500,
    body: { error: { code: "INTERNAL", message: "Something went wrong.", requestId } },
  };
}
