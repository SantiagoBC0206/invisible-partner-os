import { json, badRequest } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';
import { mapHotmartEvent } from '../_shared/hotmart.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return badRequest('Método no permitido', 405);

  const expected = Deno.env.get('HOTMART_WEBHOOK_TOKEN') ?? '';
  if (!expected) return badRequest('Webhook no configurado en el servidor.', 503);
  const token = req.headers.get('x-hotmart-hottok') ?? '';
  if (token !== expected) return badRequest('Token de webhook inválido.', 401);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return badRequest('JSON inválido.');
  }

  const url = new URL(req.url);
  const workspaceId = url.searchParams.get('ws') ?? Deno.env.get('HOTMART_WORKSPACE_ID') ?? '';
  if (!workspaceId) return badRequest('Falta el parámetro ws.', 422);

  const admin = adminClient();
  const eventId = String(payload.id ?? payload.event_id ?? '').trim();
  if (!eventId) return badRequest('El evento no contiene un identificador id.', 422);
  const eventType = String(payload.event ?? 'UNKNOWN').toUpperCase();

  const { data: existing, error: lookupError } = await admin
    .from('hotmart_events')
    .select('id, status')
    .eq('workspace_id', workspaceId)
    .eq('event_id', eventId)
    .maybeSingle();
  if (lookupError) return badRequest('No se pudo consultar el evento existente.', 500);

  if (existing && !['failed', 'received', 'processing'].includes(existing.status)) {
    return json({ ok: true, duplicate: true, status: existing.status });
  }

  let inserted: { id: string } | null = null;
  let insertError: { message: string } | null = null;
  if (existing) {
    const retry = await admin.from('hotmart_events').update({ status: 'processing', error: null, processed_at: null })
      .eq('id', existing.id).select('id').single();
    inserted = retry.data;
    insertError = retry.error;
  } else {
    const created = await admin
    .from('hotmart_events')
    .insert({
      workspace_id: workspaceId,
      event_id: eventId,
      event_type: eventType,
      transaction_code: String((((payload.data as Record<string, unknown>)?.purchase as Record<string, unknown>)?.transaction) ?? payload.transaction ?? ''),
      payload,
      status: 'processing'
    })
    .select('id')
    .single();
    inserted = created.data;
    insertError = created.error;
  }

  if (insertError || !inserted) {
    // A concurrent delivery may have inserted the same event. Return a retryable response.
    return badRequest('No se pudo reclamar el evento para procesamiento; Hotmart puede reintentar.', 503);
  }

  try {
    const sale = mapHotmartEvent(payload);

    if (sale.event === 'PURCHASE_OUT_OF_SHOPPING_CART') {
      await admin.from('hotmart_events').update({ status: 'ignored', processed_at: new Date().toISOString() }).eq('id', inserted.id);
      return json({ ok: true, ignored: true });
    }

    let productId: string | null = null;
    if (sale.productHotmartId) {
      const { data: product } = await admin
        .from('products')
        .select('id')
        .eq('workspace_id', workspaceId)
        .eq('hotmart_product_id', sale.productHotmartId)
        .maybeSingle();
      productId = product?.id ?? null;
    }

    const { data: saleId, error: rpcError } = await admin.rpc('register_sale', {
      p_workspace: workspaceId,
      p_product_id: productId,
      p_status: sale.status,
      p_gross_cents: sale.grossCents,
      p_currency: sale.currency,
      p_fee_cents: sale.feeCents,
      p_affiliate_cents: sale.affiliateCents,
      p_source: 'hotmart',
      p_external_id: sale.externalId,
      p_transaction_code: sale.transactionCode,
      p_buyer_name: sale.buyerName,
      p_buyer_email: sale.buyerEmail,
      p_coupon: sale.coupon,
      p_installments: sale.installments,
      p_sale_date: sale.saleDate,
      p_funding_status: sale.fundingStatus,
      p_raw: sale.raw
    });

    if (rpcError) throw new Error(rpcError.message);

    await admin.from('hotmart_events').update({
      status: productId ? 'processed' : 'processed_unmatched',
      processed_at: new Date().toISOString()
    }).eq('id', inserted.id);

    return json({ ok: true, sale_id: saleId, unmatched: !productId });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await admin.from('hotmart_events').update({
      status: 'failed',
      error: message,
      processed_at: new Date().toISOString()
    }).eq('id', inserted.id);
    return json({ error: message }, 500);
  }
});
