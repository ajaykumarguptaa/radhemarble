export const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'dispatched', 'delivered', 'cancelled'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]
/** The only moves an order may make. Dispatch deducts stock, cancel releases it. */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'], confirmed: ['processing', 'dispatched', 'cancelled'],
  processing: ['dispatched', 'cancelled'], dispatched: ['delivered'], delivered: [], cancelled: [],
}
export const QUOTE_STATUSES = ['requested', 'in_review', 'sent', 'approved', 'rejected', 'converted'] as const
export type QuoteStatus = (typeof QUOTE_STATUSES)[number]
export const QUOTE_TRANSITIONS: Record<QuoteStatus, QuoteStatus[]> = {
  requested: ['in_review', 'sent', 'rejected'], in_review: ['sent', 'rejected'],
  sent: ['in_review', 'approved', 'rejected'], approved: ['converted', 'rejected'], rejected: ['in_review'], converted: [],
}
export const PAYMENT_METHODS = ['cod', 'manual', 'online'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export const PAID_BY = ['cash', 'upi', 'bank', 'card', 'cheque'] as const
export type PaidBy = (typeof PAID_BY)[number]
export const PAID_BY_LABEL: Record<PaidBy, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', card: 'Card', cheque: 'Cheque' }
export const MOVEMENT_TYPES = ['stock_in', 'stock_out', 'purchase_receipt', 'reserve', 'release', 'dispatch', 'adjustment', 'damage', 'supplier_return', 'return_restock', 'return_damaged', 'transfer_out', 'transfer_in', 'sale'] as const
export type MovementType = (typeof MOVEMENT_TYPES)[number]
export const humanize = (s: string) => { const t = s.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1) }
