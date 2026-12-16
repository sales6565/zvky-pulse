/** Application errors with a stable code and HTTP status. Anything else becomes a generic 500. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
export const notFound = (what = 'Not found') => new AppError(404, 'NOT_FOUND', what);
