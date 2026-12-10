import { json, badRequest, handleOptions } from '../_shared/http.ts';
import { adminClient, requireUser, requireWorkspaceRole } from '../_shared/supabase.ts';
import { mapHotmartEvent } from '../_shared/hotmart.ts';

const TOKEN_URL = 'https://api-sec-vlc.hotmart.com/security/oauth/token';
const SALES_URL = 'https://developers.hotmart.com/payments/api/v1/sales/history';

type Credentials = { id: string | null; label: string; client_id: string; client_secret: string };

async function getToken(clientId: string, clientSecret: string): Promise<string> {
  const basic = btoa(`${clientId}:${clientSecret}`);
  const params = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret
  });
  const res = await fetch(`${TOKEN_URL}?${params.toString()}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' }
  });
  if (!res.ok) throw new Error(`Hotmart OAuth devolvió HTTP ${res.status}.`);
  const body = await res.json();
  if (!body.access_token) throw new Error('Hotmart no devolvió access_token.');
  return body.access_token as string;
}

async function credentialsFor(admin: ReturnType<typeof adminClient>, workspaceId: string, connectionId: string | null): Promise<Credentials[]> {
  let query = admin.from('hotmart_connections')
    .select('id,label,status')
    .eq('workspace_id', workspaceId);
  if (connectionId) query = query.eq('id', connectionId);
  else query = query.eq('status', 'connected');
  const { data: connections, error } = await query;
  if (error) throw new Error(error.message);

  const result: Credentials[] = [];
  for (const connection of connections ?? []) {
    const { data, error: credentialError } = await admin.rpc('get_hotmart_credentials', { p_connection: connection.id });
    if (credentialError) throw new Error(credentialError.message);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) continue;
    if (String(row.workspace_id) !== workspaceId) throw new Error('La conexión no pertenece a este espacio.');
    result.push({
      id: String(connection.id),
      label: String(connection.label ?? 'Hotmart'),
      client_id: String(row.client_id ?? ''),
      client_secret: String(row.client_secret ?? '')
    });
  }
  return result;
}

async function syncOne(
  admin: ReturnType<typeof adminClient>,
  workspaceId: string,
  credentials: Credentials,
  from: string,
  to: string
) {
  const { data: run, error: runError } = await admin.from('sync_runs').insert({
    workspace_id: workspaceId,
    source: 'hotmart',
    status: 'running',
    connection_id: credentials.id,
    details: { connection_label: credentials.label }
  }).select('id').single();
  if (runError) throw new Error(runError.message);

  let seen = 0, imported = 0, skipped = 0, failed = 0;
  const errors: string[] = [];

  try {
    const token = await getToken(credentials.client_id, credentials.client_secret);
    const start = new Date(`${from}T00:00:00Z`).getTime();
    const end = new Date(`${to}T23:59:59Z`).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
      throw new Error('Rango de fechas inválido.');
    }
    const statuses = [
      'APPROVED', 'COMPLETE', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CHARGEBACK',
      'CANCELLED', 'BLOCKED', 'EXPIRED', 'NO_FUNDS', 'OVERDUE', 'PRE_ORDER',
      'PRINTED_BILLET', 'PROCESSING_TRANSACTION', 'PROTESTED', 'STARTED',
      'UNDER_ANALISYS', 'WAITING_PAYMENT'
    ];
    const seenTransactions = new Set<string>();

    for (const transactionStatus of statuses) {
      let pageToken: string | undefined;
      do {
        const params = new URLSearchParams({
          start_date: String(start),
          end_date: String(end),
          max_results: '500',
          transaction_status: transactionStatus
        });
        if (pageToken) params.set('page_token', pageToken);

        const res = await fetch(`${SALES_URL}?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
        });
        if (!res.ok) {
          throw new Error(`Hotmart sales devolvió HTTP ${res.status} para estado ${transactionStatus}.`);
        }
        const body = await res.json();
        const items: Record<string, unknown>[] = body.items ?? body.results ?? [];

        for (const item of items) {
          seen += 1;
          try {
            const sale = mapHotmartEvent(item);
            if (!sale.externalId) { skipped += 1; continue; }
            if (seenTransactions.has(sale.externalId)) { skipped += 1; continue; }
            seenTransactions.add(sale.externalId);

            let productId: string | null = null;
            if (sale.productHotmartId) {
              const { data: product } = await admin.from('products')
                .select('id').eq('workspace_id', workspaceId)
                .eq('hotmart_product_id', sale.productHotmartId).maybeSingle();
              productId = product?.id ?? null;
            }

            const { error } = await admin.rpc('register_sale', {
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
            if (error) throw new Error(error.message);
            imported += 1;
          } catch (err) {
            failed += 1;
            errors.push(err instanceof Error ? err.message : String(err));
          }
        }
        pageToken = body.page_info?.next_page_token ?? body.next_page_token ?? body.page_token ?? undefined;
      } while (pageToken);
    }

    await admin.from('sync_runs').update({
      status: failed > 0 ? 'partial' : 'success',
      finished_at: new Date().toISOString(),
      items_seen: seen, items_imported: imported, items_skipped: skipped, items_failed: failed,
      details: { connection_label: credentials.label, errors: errors.slice(0, 50) }
    }).eq('id', run.id);

    if (credentials.id) {
      await admin.rpc('mark_hotmart_connection', {
        p_connection: credentials.id,
        p_status: 'connected',
        p_error: null
      });
    }
    return { connection_id: credentials.id, label: credentials.label, ok: true, seen, imported, skipped, failed, errors: errors.slice(0, 20) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await admin.from('sync_runs').update({
      status: 'failed', finished_at: new Date().toISOString(), error: message,
      items_seen: seen, items_imported: imported, items_skipped: skipped, items_failed: failed,
      details: { connection_label: credentials.label }
    }).eq('id', run.id);
    if (credentials.id) {
      await admin.rpc('mark_hotmart_connection', {
        p_connection: credentials.id,
        p_status: 'error',
        p_error: message.slice(0, 800)
      });
    }
    return { connection_id: credentials.id, label: credentials.label, ok: false, error: message };
  }
}

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return badRequest('Método no permitido', 405);

  let workspaceId = '', from = '', to = '', connectionId: string | null = null;
  try {
    const body = await req.json();
    workspaceId = String(body.workspace_id ?? '');
    from = String(body.from ?? '');
    to = String(body.to ?? '');
    connectionId = body.connection_id ? String(body.connection_id) : null;
  } catch {
    return badRequest('JSON inválido.');
  }
  if (!workspaceId || !from || !to) return badRequest('workspace_id, from y to son obligatorios.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return badRequest('Las fechas deben tener formato YYYY-MM-DD.');
  }

  let userId = '';
  try {
    const auth = await requireUser(req);
    userId = auth.user.id;
    await requireWorkspaceRole(userId, workspaceId, ['owner', 'admin', 'operator']);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'No autorizado' }, 401);
  }

  const admin = adminClient();
  let credentials: Credentials[] = [];
  try {
    credentials = await credentialsFor(admin, workspaceId, connectionId);
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : 'No se pudieron leer las conexiones.', 500);
  }

  if (!credentials.length) {
    // Compatibility for installations that still keep a single global OAuth
    // credential. New workspaces should connect their own Hotmart account.
    const clientId = Deno.env.get('HOTMART_CLIENT_ID') ?? '';
    const clientSecret = Deno.env.get('HOTMART_CLIENT_SECRET') ?? '';
    if (!clientId || !clientSecret) {
      return badRequest('No hay una cuenta Hotmart conectada para este espacio. Conéctala en Configuración → Hotmart.', 503);
    }
    credentials = [{ id: null, label: 'Hotmart (configuración global)', client_id: clientId, client_secret: clientSecret }];
  }

  const results: Awaited<ReturnType<typeof syncOne>>[] = [];
  for (const connection of credentials) {
    results.push(await syncOne(admin, workspaceId, connection, from, to));
  }

  const aggregate = results.reduce((total, item) => ({
    seen: total.seen + Number(item.seen ?? 0),
    imported: total.imported + Number(item.imported ?? 0),
    skipped: total.skipped + Number(item.skipped ?? 0),
    failed: total.failed + Number(item.failed ?? 0)
  }), { seen: 0, imported: 0, skipped: 0, failed: 0 });

  const hardFailure = results.length > 0 && results.every((item) => item.ok === false);
  if (hardFailure) {
    return json({ error: results[0].error ?? 'No se pudo sincronizar Hotmart.', connections: results }, 502);
  }
  return json({ ok: true, ...aggregate, connections: results });
});
