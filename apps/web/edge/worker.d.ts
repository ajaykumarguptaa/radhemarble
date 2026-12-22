declare const worker: { fetch(request: Request, env: object): Promise<Response> }
export default worker
export function csp(api: string): string
export function securityHeaders(api: string): Record<string, string>
export function isPage(path: string): boolean
export function renderPage(path: string, html: string, api: string, get?: (url: string, init?: RequestInit) => Promise<Response>): Promise<{ html: string; status: number }>
