import { json, badRequest, handleOptions } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';
import { mapHotmartEvent } from '../_shared/hotmart.ts';

type Resolved = { workspaceId: string; connectionId: string | null; expectedToken: string };

async function resolveConnection(admin: ReturnType<typeof adminClient>, connectionId: string) {
  const { data, error } = await admin.rpc('get_hotmart_credentials', { p_connection: connectionId });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    workspaceId: String(row.workspace_id),
    connectionId,
    expectedToken: String(row.webhook_token)
  };
}

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return badRequest('Método no permitido', 405);

  const url = new URL(req.url);
  const connectionId = url.searchParams.get('connection');
  const legacyWorkspace = url.searchParams.get('ws') ?? Deno.env.get('HOTMART_WORKSPACE_ID') ?? '';
  const admin = adminClient();

  let resolved: Resolved | null = null;
  if (connectionId) {
    try {
      resolved = await resolveConnection(admin, connectionId);
    } catch (err) {
      return badRequest(err instanceof Error ? err.message : 'No se pudo leer la conexión.', 500);
    }
    if (!resolved) return badRequest('Conexión Hotmart no encontrada.', 404);
  } else if (legacyWorkspace) {
    const expectedToken = Deno.env.get('HOTMART_WEBHOOK_TOKEN') ?? '';
    if (!expectedToken) return badRequest('Webhook no configurado en el servidor.', 503);
    resolved = { workspaceId: legacyWorkspace, connectionId: null, expectedToken };
  } else {
    return badRequest('Falta el identificador de la conexión Hotmart.', 422);
  }

  const token = req.headers.get('x-hotmart-hottok') ?? '';
  if (token !== resolved.expectedToken) return badRequest('Token de webhook inválido.', 401);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return badRequest('JSON inválido.');
  }

  const eventId = String(payload.id ?? payload.event_id ?? '').trim();
  if (!eventId) return badRequest('El evento no contiene un identificador id.', 422);
  const eventType = String(payload.event ?? 'UNKNOWN').toUpperCase();
  const purchase = (payload.data as Record<string, unknown> | undefined)?.purchase as Record<string, unknown> | undefined;
  const transactionCode = String(purchase?.transaction ?? payload.transaction ?? '');

  const { data: existing, error: lookupError } = await admin
    .from('hotmart_events')
    .select('id, status')
    .eq('workspace_id', resolved.workspaceId)
    .eq('event_id', eventId)
    .maybeSingle();
  if (lookupError) return badRequest('No se pudo consultar el evento existente.', 500);

  if (existing && !['failed', 'received', 'processing'].includes(existing.status)) {
    return json({ ok: true, duplicate: true, status: existing.status });
  }

  let inserted: { id: string } | null = null;
  let insertError: { message: string } | null = null;

  if (existing) {
    // Un reintento de Hotmart debe poder reclamar un evento que quedó a medias.
    const retry = await admin
      .from('hotmart_events')
      .update({ status: 'processing', error: null, processed_at: null })
      .eq('id', existing.id)
      .select('id')
      .single();
    inserted = retry.data;
    insertError = retry.error;
  } else {
    const created = await admin
      .from('hotmart_events')
      .insert({
        workspace_id: resolved.workspaceId,
        connection_id: resolved.connectionId,
        event_id: eventId,
        event_type: eventType,
        transaction_code: transactionCode,
        payload,
        status: 'processing'
      })
      .select('id')
      .single();
    inserted = created.data;
    insertError = created.error;
  }

  if (insertError || !inserted) {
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
        .eq('workspace_id', resolved.workspaceId)
        .eq('hotmart_product_id', sale.productHotmartId)
        .maybeSingle();
      productId = product?.id ?? null;
    }

    const { data: saleId, error: rpcError } = await admin.rpc('register_sale', {
      p_workspace: resolved.workspaceId,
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

    if (resolved.connectionId) {
      await admin.rpc('mark_hotmart_connection', {
        p_connection: resolved.connectionId,
        p_status: 'connected',
        p_error: null
      });
    }

    return json({ ok: true, sale_id: saleId, unmatched: !productId, review: !productId });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await admin.from('hotmart_events').update({
      status: 'failed',
      error: message,
      processed_at: new Date().toISOString()
    }).eq('id', inserted.id);
    if (resolved.connectionId) {
      await admin.rpc('mark_hotmart_connection', {
        p_connection: resolved.connectionId,
        p_status: 'error',
        p_error: message.slice(0, 800)
      });
    }
    return json({ error: message }, 500);
  }
});
