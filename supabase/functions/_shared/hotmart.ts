import { toCents } from './http.ts';

export type HotmartSale = {
  externalId: string | null;
  transactionCode: string | null;
  productHotmartId: string | null;
  status: 'pending' | 'approved' | 'partially_refunded' | 'refunded' | 'chargeback' | 'canceled';
  buyerName: string | null;
  buyerEmail: string | null;
  grossCents: number;
  /** Null means Hotmart did not provide a documented, verifiable refund amount. */
  refundCents: number | null;
  currency: string;
  feeCents: number;
  affiliateCents: number;
  coupon: string | null;
  installments: number | null;
  saleDate: string;
  fundingStatus: 'pending' | 'settled' | 'withdrawn' | 'banked';
  event: string;
  raw: unknown;
};

const STATUS_BY_VALUE: Record<string, HotmartSale['status']> = {
  APPROVED: 'approved', COMPLETE: 'approved', COMPLETED: 'approved',
  PARTIALLY_REFUNDED: 'partially_refunded', REFUNDED: 'refunded',
  CHARGEBACK: 'chargeback', PROTESTED: 'chargeback', DISPUTE: 'chargeback',
  CANCELED: 'canceled', CANCELLED: 'canceled',
  WAITING_PAYMENT: 'pending', PENDING: 'pending', DELAYED: 'pending',
  BILLET_PRINTED: 'pending', PRINTED_BILLET: 'pending', STARTED: 'pending',
  BLOCKED: 'pending', EXPIRED: 'pending', NO_FUNDS: 'pending', OVERDUE: 'pending',
  PRE_ORDER: 'pending', PROCESSING_TRANSACTION: 'pending', UNDER_ANALISYS: 'pending'
};

const STATUS_BY_EVENT: Record<string, HotmartSale['status']> = {
  PURCHASE_APPROVED: 'approved', PURCHASE_COMPLETE: 'approved',
  PURCHASE_DELAYED: 'pending', PURCHASE_BILLET_PRINTED: 'pending',
  PURCHASE_OUT_OF_SHOPPING_CART: 'canceled', PURCHASE_CANCELED: 'canceled',
  PURCHASE_REFUNDED: 'refunded', PURCHASE_CHARGEBACK: 'chargeback',
  PURCHASE_PROTEST: 'chargeback', SUBSCRIPTION_CANCELLATION: 'canceled'
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function parseHotmartDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return new Date().toISOString();
  const numeric = typeof value === 'number' || /^\d+$/.test(String(value));
  const parsed = new Date(numeric ? Number(value) : String(value));
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

/** Normalizes both Hotmart Purchase Webhook V2 and Sales History records. */
export function mapHotmartEvent(payload: Record<string, unknown>): HotmartSale {
  const data = record(payload.data ?? payload);
  const purchase = record(data.purchase ?? data);
  const product = record(data.product ?? purchase.product);
  const price = record(purchase.price);
  const fullPrice = record(purchase.full_price);
  const buyer = record(purchase.buyer ?? data.buyer);
  const fee = record(purchase.hotmart_fee ?? purchase.fee);
  const affiliate = record(purchase.affiliate);
  const event = String(payload.event ?? data.event ?? '').toUpperCase();
  const rawStatus = String(purchase.status ?? data.status ?? '').toUpperCase();
  const currency = String(fullPrice.currency_value ?? price.currency_value ?? price.currency_code ?? price.currency ?? purchase.currency ?? 'USD').toUpperCase();
  const gross = fullPrice.value ?? price.value ?? purchase.price ?? 0;
  const feeValue = fee.value ?? fee.total ?? purchase.hotmart_fee;
  const affiliateValue = affiliate.commission ?? affiliate.value ?? 0;

  // Hotmart documents PARTIALLY_REFUNDED as a status but does not document
  // a refunded-amount field in the Purchase Webhook V2 payload. Never infer
  // a partial refund from full_price; leave it pending reconciliation.
  const status = rawStatus === 'PARTIALLY_REFUNDED'
    ? 'partially_refunded'
    : (STATUS_BY_EVENT[event] ?? STATUS_BY_VALUE[rawStatus] ?? 'pending');
  const transaction = purchase.transaction ?? data.transaction ?? null;
  const saleDate = purchase.order_date ?? purchase.approved_date ?? purchase.date ?? payload.creation_date;

  return {
    externalId: transaction ? String(transaction) : null,
    transactionCode: transaction ? String(transaction) : null,
    productHotmartId: product.id !== undefined && product.id !== null ? String(product.id) : null,
    status,
    buyerName: buyer.name ? String(buyer.name) : null,
    buyerEmail: buyer.email ? String(buyer.email) : null,
    grossCents: toCents(gross),
    refundCents: null,
    currency: currency.slice(0, 3),
    feeCents: toCents(feeValue),
    affiliateCents: toCents(affiliateValue),
    coupon: String(record(purchase.offer).coupon_code ?? purchase.coupon ?? '') || null,
    installments: Number(record(purchase.payment).installments_number ?? purchase.installments) || null,
    saleDate: parseHotmartDate(saleDate),
    fundingStatus: 'pending',
    event,
    raw: payload
  };
}
