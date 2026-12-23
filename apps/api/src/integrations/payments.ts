import { AppError } from '../utils/errors.ts'
/**
 * Order code only knows this interface. To add Razorpay or Cashfree, implement it and
 * register it below. An order becomes paid only through a verified webhook or a staff
 * confirmation, never because a browser said so.
 */
export type VerifiedPayment = { reference: string; orderId: string; amountPaise: number; status: 'confirmed' | 'failed' }
export interface PaymentProvider {
  readonly name: string
  createPayment(i: { orderId: string; orderNumber: string; amountPaise: number }): Promise<{ reference: string; clientPayload: Record<string, unknown> }>
  /** Must check the provider's signature over the raw body, and throw if it does not match. */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<VerifiedPayment>
}
const providers = new Map<string, PaymentProvider>()
export const registerPaymentProvider = (p: PaymentProvider) => void providers.set(p.name, p)
export const activeProvider = () => providers.values().next().value ?? null
export function getProvider(name: string) {
  const p = providers.get(name)
  if (!p) throw new AppError(404, 'not_found', 'Unknown payment provider')
  return p
}
