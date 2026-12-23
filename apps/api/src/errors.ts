/** Errors carry a stable code; the web client translates it. */
export class AppError extends Error {
  constructor(public status: number, public code: string, detail?: string) {
    super(detail ?? code);
  }
}
export const notFound = () => new AppError(404, "not_found");
