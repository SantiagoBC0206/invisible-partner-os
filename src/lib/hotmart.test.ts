import { describe, expect, it } from 'vitest';
import { mapHotmartEvent } from '../../supabase/functions/_shared/hotmart';

describe('mapHotmartEvent', () => {
  it('maps a Purchase Webhook V2 approved purchase using full_price', () => {
    const sale = mapHotmartEvent({
      id: 'evt-1', event: 'PURCHASE_APPROVED', creation_date: 1700000000000,
      data: {
        product: { id: 12345 },
        buyer: { name: 'Buyer', email: 'buyer@example.test' },
        purchase: {
          transaction: 'HP-123', status: 'APPROVED', order_date: 1700000000000,
          full_price: { value: 125.50, currency_value: 'USD' },
          price: { value: 100, currency_value: 'USD' }
        }
      }
    });
    expect(sale.externalId).toBe('HP-123');
    expect(sale.grossCents).toBe(12550);
    expect(sale.currency).toBe('USD');
    expect(sale.status).toBe('approved');
  });

  it('recognizes a partial refund without inventing the refund amount', () => {
    const sale = mapHotmartEvent({
      id: 'evt-2', event: 'PURCHASE_REFUNDED',
      data: { purchase: { transaction: 'HP-456', status: 'PARTIALLY_REFUNDED', full_price: { value: 200, currency_value: 'BRL' } } }
    });
    expect(sale.status).toBe('partially_refunded');
    expect(sale.grossCents).toBe(20000);
    expect(sale.refundCents).toBeNull();
  });

  it('does not interpret subscription cancellation as a refund', () => {
    const sale = mapHotmartEvent({
      event: 'SUBSCRIPTION_CANCELLATION',
      data: { purchase: { transaction: 'HP-789', status: 'CANCELLED', price: { value: 80, currency_value: 'USD' } } }
    });
    expect(sale.status).toBe('canceled');
    expect(sale.refundCents).toBeNull();
  });

  it('maps a full refund status', () => {
    const sale = mapHotmartEvent({
      event: 'PURCHASE_REFUNDED',
      data: { purchase: { transaction: 'HP-999', status: 'REFUNDED', price: { value: 45, currency_value: 'EUR' } } }
    });
    expect(sale.status).toBe('refunded');
    expect(sale.grossCents).toBe(4500);
  });
});
