export class AppError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) { super(message) }
}
export const notFound = (what = 'Resource') => new AppError(404, 'not_found', `${what} not found`)
export const badRequest = (message: string, details?: unknown) => new AppError(400, 'bad_request', message, details)
export const conflict = (message: string, code = 'conflict') => new AppError(409, code, message)
export const unauthorized = (message = 'Please sign in to continue') => new AppError(401, 'unauthorized', message)
export const viewOnly = () => new AppError(403, 'view_only', 'This website is for viewing only. Please contact us to buy.')
export const forbidden = (message = 'You do not have permission to do this') => new AppError(403, 'forbidden', message)
