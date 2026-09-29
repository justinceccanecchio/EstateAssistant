/** A user-facing error with an HTTP status. Messages are safe to show. */
export class ServiceError extends Error {
  constructor(
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
  }
}
