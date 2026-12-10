import { badRequest, handleOptions, json } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';

const SYSTEM_PROMPT = `Eres el Asistente de Invisible Partner OS, un sistema privado de gestión de negocios digitales.
Responde siempre en español, de forma breve, concreta y profesional.
Usa únicamente los datos del contexto entregado; si un dato no está, dilo claramente y no lo inventes.
No reveles credenciales, tokens ni información de otros espacios de trabajo.
No ejecutes acciones: solo consulta y explica. Las acciones financieras se preparan y el usuario las confirma en la interfaz.`;

type Json = Record<string, unknown>;

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return badRequest('Método no permitido', 405);

  let body: Json;
  try {
    body = await req.json();
  } catch {
    return badRequest('JSON inválido.');
  }

  let userClient;
  let user;
  try {
    const auth = await requireUser(req);
    userClient = auth.client;
    user = auth.user;
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'No autorizado' }, 401);
  }

  if (body.confirm_action_id) {
    return confirmAction(
      userClient,
      user.id,
      String(body.confirm_action_id),
      body.account_id ? String(body.account_id) : null
    );
  }

  const workspaceId = String(body.workspace_id ?? '');
  const message = String(body.message ?? '').trim();
  const context = String(body.context ?? '');
  if (!workspaceId || !message) return badRequest('workspace_id y message son obligatorios.');

  const { data: membership, error: membershipError } = await userClient
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (membershipError) return json({ error: membershipError.message }, 500);
  if (!membership) return json({ error: 'No perteneces a este espacio de trabajo.' }, 403);

  const thread = await ensureThread(userClient, workspaceId, user.id, body.thread_id ? String(body.thread_id) : null, message);
  if ('error' in thread) return json({ error: thread.error }, 400);

  await userClient.from('assistant_messages').insert({
    thread_id: thread.id,
    workspace_id: workspaceId,
    user_id: user.id,
    role: 'user',
    content: message,
    data: { context }
  });

  const proposal = await proposeAction(userClient, workspaceId, message);
  if (proposal) {
    const { data: action, error: actionError } = await userClient.from('assistant_actions').insert({
      workspace_id: workspaceId,
      user_id: user.id,
      thread_id: thread.id,
      action: proposal.action,
      params: proposal.params,
      summary: proposal.summary,
      status: 'pending'
    }).select('id, summary, status, action, params').single();
    if (actionError) return json({ error: actionError.message }, 500);

    const reply = `${proposal.reply}\n\nCuando confirmes, ejecutaré la operación y registraré el resultado en la auditoría.`;
    await saveAssistantMessage(userClient, thread.id, workspaceId, user.id, reply, {
      action: action.id,
      summary: action.summary
    });
    return json({ thread_id: thread.id, reply, action, data: { pending: true } });
  }

  let reply = await answerQuery(userClient, workspaceId, message);
  if (!reply) {
    reply = await answerWithLlm(userClient, workspaceId, message, context);
  }
  if (!reply) {
    reply = 'Puedo consultar ventas, ingresos, gastos, saldos, cartera, tasas y obligaciones. También puedo preparar ventas, gastos, ingresos y operaciones de cartera para que las confirmes. Prueba con una instrucción como “¿Cuánto hemos ganado este mes?” o “Registra un gasto de 200.000 pesos en publicidad”.';
  }

  await saveAssistantMessage(userClient, thread.id, workspaceId, user.id, reply, {});
  return json({ thread_id: thread.id, reply, action: null, data: {} });
});

async function ensureThread(
  client: any,
  workspaceId: string,
  userId: string,
  threadId: string | null,
  message: string
): Promise<{ id: string } | { error: string }> {
  if (threadId) {
    const { data, error } = await client.from('assistant_threads')
      .select('id').eq('id', threadId).eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle();
    if (error) return { error: error.message };
    if (!data) return { error: 'Conversación no encontrada.' };
    return { id: data.id as string };
  }
  const title = message.length > 58 ? `${message.slice(0, 58)}…` : message;
  const { data, error } = await client.from('assistant_threads').insert({
    workspace_id: workspaceId,
    user_id: userId,
    title
  }).select('id').single();
  if (error || !data) return { error: error?.message ?? 'No se pudo crear la conversación.' };
  return { id: data.id as string };
}

async function saveAssistantMessage(
  client: any, threadId: string, workspaceId: string, userId: string,
  content: string, data: Json
) {
  await client.from('assistant_messages').insert({
    thread_id: threadId,
    workspace_id: workspaceId,
    user_id: userId,
    role: 'assistant',
    content,
    data
  });
  await client.from('assistant_threads').update({ updated_at: new Date().toISOString() }).eq('id', threadId);
}

/* --------------------------- deterministic queries ------------------------ */

async function answerQuery(client: any, workspaceId: string, message: string): Promise<string | null> {
  const text = normalize(message);

  if (matches(text, ['explica', 'que es', 'que significa', 'como se calcula']) && matches(text, ['margen', 'roas', 'roi', 'ticket', 'reembolso'])) {
    return 'Margen = utilidad / ingreso neto. ROI = utilidad / inversión. ROAS = ingreso atribuible / gasto publicitario. Ticket promedio = ventas netas / número de ventas. Tasa de reembolsos = valor reembolsado / ventas brutas. Todos se calculan en el servidor sobre centavos enteros y usan la tasa histórica de cada operación.';
  }

  if (matches(text, ['ganado', 'utilidad', 'rentabilidad', 'margen', 'roi', 'ingreso neto', 'resultado'])) {
    const current = await dashboard(client, workspaceId, monthRange(0));
    const previous = await dashboard(client, workspaceId, monthRange(-1));
    if (!current) return null;
    const k = current.kpis ?? {};
    const p = previous?.kpis ?? {};
    const delta = Number(p.profit_cents ?? 0) !== 0
      ? ((Number(k.profit_cents ?? 0) - Number(p.profit_cents ?? 0)) / Math.abs(Number(p.profit_cents ?? 0))) * 100
      : null;
    return [
      `Este mes el ingreso neto es ${money(k.net_revenue_cents, current.base_currency)} y la utilidad es ${money(k.profit_cents, current.base_currency)}.`,
      `Margen ${pct(k.margin_bps)}, ROI ${pct(k.roi_bps)} y ROAS ${pct(k.roas_bps)}.`,
      delta === null ? '' : `Frente al mes anterior, la utilidad ${delta >= 0 ? 'creció' : 'cayó'} ${Math.abs(delta).toFixed(1)}%.`
    ].filter(Boolean).join(' ');
  }

  if (matches(text, ['disponible', 'saldo', 'cuánto dinero', 'cuanto dinero', 'caja', 'efectivo'])) {
    const { data } = await client.from('account_balances').select('name,currency,balance_cents').eq('workspace_id', workspaceId);
    const rows = (data ?? []) as Json[];
    if (!rows.length) return 'No hay cuentas financieras registradas. Puedes crear una en Finanzas.';
    const byCurrency = new Map<string, number>();
    for (const row of rows) {
      const currency = String(row.currency ?? '');
      byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + Number(row.balance_cents ?? 0));
    }
    const detail = [...byCurrency.entries()].map(([currency, cents]) => money(cents, currency)).join(' · ');
    return `El dinero disponible por cuenta es: ${detail}. Las posiciones de cartera se muestran aparte y no se suman al efectivo.`;
  }

  if (matches(text, ['cartera', 'acciones', 'portafolio', 'nvidia', 'apple', 'inversión bursátil', 'rendimiento de mis activos'])) {
    const { data } = await client.from('portfolio_positions').select('*').eq('workspace_id', workspaceId);
    const rows = (data ?? []) as Json[];
    if (!rows.length) return 'No hay posiciones registradas en la cartera de inversiones.';
    const open = rows.filter((row) => Number(row.quantity ?? 0) > 0);
    const invested = open.reduce((sum, row) => sum + Number(row.invested_cents ?? 0), 0);
    const value = open.reduce((sum, row) => sum + Number(row.market_value_cents ?? 0), 0);
    const unrealized = open.reduce((sum, row) => sum + Number(row.unrealized_cents ?? 0), 0);
    const realized = rows.reduce((sum, row) => sum + Number(row.realized_cents ?? 0), 0);
    const currency = String(open[0]?.currency ?? 'USD');
    const detail = open.slice(0, 5).map((row) =>
      `${row.symbol}: ${Number(row.quantity).toLocaleString('es-CO', { maximumFractionDigits: 4 })} und., valor ${money(row.market_value_cents, row.currency)}`
    ).join('; ');
    return `La cartera tiene ${open.length} posiciones abiertas. Invertido ${money(invested, currency)}, valor actual ${money(value, currency)}, ganancia/pérdida no realizada ${money(unrealized, currency)} y realizada ${money(realized, currency)}. ${detail}. Los precios son valoraciones manuales, no cotizaciones en vivo.`;
  }

  if (matches(text, ['debo', 'deuda', 'por pagar', 'obligaciones', 'pagos pendientes', 'proveedores'])) {
    const { data } = await client.from('payment_obligations').select('*').eq('workspace_id', workspaceId);
    const rows = (data ?? []) as Json[];
    if (!rows.length) return 'No hay obligaciones de pago pendientes.';
    const total = rows.reduce((sum, row) => sum + Number(row.pending_cents ?? 0), 0);
    const currency = String(rows[0]?.currency ?? 'COP');
    const detail = rows.slice(0, 6).map((row) => `${row.beneficiary_name}: ${money(row.pending_cents, row.currency)} (${row.description})`).join('; ');
    return `Tienes ${rows.length} obligaciones pendientes por ${money(total, currency)}. ${detail}.`;
  }

  if (matches(text, ['compara', 'comparar', 'mes anterior', 'variación', 'variacion'])) {
    const current = await dashboard(client, workspaceId, monthRange(0));
    const previous = await dashboard(client, workspaceId, monthRange(-1));
    if (!current || !previous) return null;
    const c = current.kpis ?? {};
    const p = previous.kpis ?? {};
    const delta = Number(p.gross_cents ?? 0) > 0
      ? ((Number(c.gross_cents ?? 0) - Number(p.gross_cents ?? 0)) / Number(p.gross_cents ?? 0)) * 100
      : null;
    return `Ventas brutas este mes: ${money(c.gross_cents, current.base_currency)} (${c.sales_count ?? 0} ventas). Mes anterior: ${money(p.gross_cents, current.base_currency)} (${p.sales_count ?? 0} ventas). ${delta === null ? 'No hay base suficiente para calcular la variación.' : `Variación: ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%.`} Utilidad actual ${money(c.profit_cents, current.base_currency)} frente a ${money(p.profit_cents, current.base_currency)}.`;
  }

  if (matches(text, ['productos con pérdida', 'productos con perdida', 'pierden', 'no rentables', 'pérdida', 'perdida'])) {
    const { data: sales } = await client.from('sales').select('product_id,gross_cents,fee_cents,affiliate_cents,net_cents,products(name)').eq('workspace_id', workspaceId).eq('status', 'approved').is('deleted_at', null);
    const { data: expenses } = await client.from('expenses').select('product_id,amount_cents').eq('workspace_id', workspaceId).is('voided_at', null);
    const byProduct = new Map<string, { name: string; net: number; expenses: number }>();
    for (const sale of (sales ?? []) as any[]) {
      const id = sale.product_id ?? 'unclassified';
      const item = byProduct.get(id) ?? { name: sale.products?.name ?? 'Sin clasificar', net: 0, expenses: 0 };
      item.net += Number(sale.net_cents ?? 0);
      byProduct.set(id, item);
    }
    for (const expense of (expenses ?? []) as any[]) {
      if (!expense.product_id) continue;
      const item = byProduct.get(expense.product_id);
      if (item) item.expenses += Number(expense.amount_cents ?? 0);
    }
    const losses = [...byProduct.values()].map((item) => ({ ...item, profit: item.net - item.expenses })).filter((item) => item.profit < 0);
    if (!losses.length) return 'No encontré productos con pérdida con los datos actuales. Ten en cuenta que solo puedo comparar ventas y gastos que estén asociados a un producto.';
    const currency = await workspaceCurrency(client, workspaceId);
    return `Productos con pérdida: ${losses.map((item) => `${item.name} (${money(item.profit, currency)})`).join(', ')}. Revisa si los gastos están correctamente asociados.`;
  }

  if (matches(text, ['tasa', 'trm', 'dólar', 'dolar', 'euro', 'divisa', 'cambio'])) {
    const { data } = await client.from('fx_rate_status').select('*').eq('workspace_id', workspaceId);
    const rows = (data ?? []) as Json[];
    if (!rows.length) return 'No hay tasas de cambio registradas. La actualización automática puede tardar unos segundos; también puedes revisar Divisas.';
    return `Tasas más recientes: ${rows.slice(0, 8).map((row) => `1 ${row.base_currency} = ${Number(row.rate).toLocaleString('es-CO', { maximumFractionDigits: 6 })} ${row.quote_currency} (${row.source}, vigencia ${row.effective_date})`).join('; ')}.`;
  }

  if (matches(text, ['ventas de', 'últimas ventas', 'ultimas ventas', 'ventas recientes'])) {
    const { data } = await client.from('sales').select('buyer_name,gross_cents,currency,status,sale_date,products(name)').eq('workspace_id', workspaceId).is('deleted_at', null).order('sale_date', { ascending: false }).limit(6);
    const rows = (data ?? []) as any[];
    if (!rows.length) return 'No hay ventas registradas.';
    return `Últimas ventas: ${rows.map((row) => `${row.buyer_name ?? 'Comprador'} · ${row.products?.name ?? 'Sin producto'} · ${money(row.gross_cents, row.currency)} · ${row.status}`).join('; ')}.`;
  }

  if (matches(text, ['creadores', 'asociaciones', 'productos'])) {
    const [{ data: creators }, { data: products }, { data: partnerships }] = await Promise.all([
      client.from('creators').select('name,status').eq('workspace_id', workspaceId).order('name').limit(12),
      client.from('products').select('name,status').eq('workspace_id', workspaceId).order('name').limit(12),
      client.from('partnerships').select('name,status').eq('workspace_id', workspaceId).order('name').limit(12)
    ]);
    return `Creadores: ${(creators ?? []).map((row: any) => row.name).join(', ') || 'sin registros'}. Productos: ${(products ?? []).map((row: any) => row.name).join(', ') || 'sin registros'}. Asociaciones: ${(partnerships ?? []).map((row: any) => row.name).join(', ') || 'sin registros'}.`;
  }

  return null;
}

async function dashboard(client: any, workspaceId: string, range: { from: string; to: string }) {
  const { data } = await client.rpc('dashboard_summary', { p_workspace: workspaceId, p_from: range.from, p_to: range.to });
  return data as Json | null;
}

/* ------------------------------- proposals -------------------------------- */

type Proposal = { action: string; params: Json; summary: string; reply: string };

async function proposeAction(client: any, workspaceId: string, message: string): Promise<Proposal | null> {
  const text = normalize(message);

  if (matches(text, ['registra', 'registrar', 'anota', 'crea']) && matches(text, ['venta'])) {
    const amount = extractAmount(text);
    const productName = extractAfter(text, ['producto', 'del producto', 'para el producto']);
    if (!amount || !productName) return null;
    const product = await findOne(client, 'products', workspaceId, productName);
    if (!product) {
      return {
        action: 'noop',
        params: {},
        summary: '',
        reply: `No encontré un producto llamado “${productName}”. Créalo en Productos o escribe el nombre exacto.`
      };
    }
    const buyer = extractBuyer(text);
    const currency = extractCurrency(text) ?? String(product.currency ?? 'USD');
    return {
      action: 'sale',
      params: {
        product_id: product.id,
        gross_cents: amount.cents,
        currency,
        buyer_name: buyer,
        status: 'approved',
        source: matches(text, ['hotmart']) ? 'hotmart' : 'manual'
      },
      summary: `Venta de ${money(amount.cents, currency)} del producto “${product.name}”${buyer ? ` para ${buyer}` : ''}.`,
      reply: `Preparé una venta de ${money(amount.cents, currency)} del producto “${product.name}”${buyer ? ` para ${buyer}` : ''}.`
    };
  }

  if (matches(text, ['registra', 'registrar', 'anota', 'crea']) && matches(text, ['gasto'])) {
    const amount = extractAmount(text);
    if (!amount) return null;
    const categoryName = extractAfter(text, ['en', 'de', 'categoría', 'categoria']);
    const category = categoryName ? await findOne(client, 'expense_categories', workspaceId, categoryName) : null;
    const currency = extractCurrency(text) ?? 'COP';
    return {
      action: 'expense',
      params: {
        description: categoryName ? `Gasto en ${categoryName}` : 'Gasto registrado por el asistente',
        amount_cents: amount.cents,
        currency,
        category_id: category?.id ?? null,
        paid_by: 'operator',
        deductible: true
      },
      summary: `Gasto de ${money(amount.cents, currency)}${categoryName ? ` en ${categoryName}` : ''}.`,
      reply: `Preparé un gasto de ${money(amount.cents, currency)}${categoryName ? ` en ${categoryName}` : ''}.`
    };
  }

  if (matches(text, ['registra', 'registrar', 'anota']) && matches(text, ['ingreso', 'aporte'])) {
    const amount = extractAmount(text);
    if (!amount) return null;
    const currency = extractCurrency(text) ?? 'COP';
    const { data: accounts } = await client.from('financial_accounts').select('id,name,currency').eq('workspace_id', workspaceId).eq('is_active', true).eq('currency', currency).limit(1);
    const account = (accounts ?? [])[0];
    return {
      action: 'income',
      params: {
        account_id: account?.id ?? null,
        amount_cents: amount.cents,
        currency,
        description: 'Ingreso registrado por el asistente',
        movement_type: matches(text, ['aporte', 'capital']) ? 'capital_contribution' : 'adjustment'
      },
      summary: `Ingreso de ${money(amount.cents, currency)}${account ? ` en ${account.name}` : ''}.`,
      reply: account
        ? `Preparé un ingreso de ${money(amount.cents, currency)} en la cuenta ${account.name}.`
        : `Preparé un ingreso de ${money(amount.cents, currency)}, pero no hay una cuenta activa en ${currency}. Créala en Finanzas antes de confirmar.`
    };
  }

  if (matches(text, ['compra', 'comprar', 'registra']) && matches(text, ['acciones', 'acción', 'accion', 'posición', 'posicion'])) {
    const qty = extractQuantity(text);
    const price = extractPrice(text);
    const symbol = extractSymbol(text);
    if (qty && price && symbol) {
      const portfolio = await firstPortfolio(client, workspaceId);
      if (!portfolio) return { action: 'noop', params: {}, summary: '', reply: 'No hay una cartera creada. Crea una en Inversiones antes de registrar la compra.' };
      const asset = await findAsset(client, workspaceId, portfolio.id, symbol);
      return {
        action: 'portfolio_buy',
        params: {
          portfolio_id: portfolio.id,
          asset_id: asset?.id ?? null,
          symbol,
          name: asset?.name ?? symbol,
          quantity: qty,
          price_cents: price.cents,
          currency: portfolio.currency,
          create_asset: !asset
        },
        summary: `Compra de ${qty} ${symbol} a ${money(price.cents, portfolio.currency)} por unidad.`,
        reply: `Preparé el registro de ${qty} acciones de ${symbol} a ${money(price.cents, portfolio.currency)} cada una en la cartera ${portfolio.name}.`
      };
    }
  }

  if (matches(text, ['vende', 'vender', 'registra']) && matches(text, ['acciones', 'acción', 'accion'])) {
    const qty = extractQuantity(text);
    const price = extractPrice(text);
    const symbol = extractSymbol(text);
    if (qty && price && symbol) {
      const portfolio = await firstPortfolio(client, workspaceId);
      if (!portfolio) return { action: 'noop', params: {}, summary: '', reply: 'No hay una cartera creada.' };
      const asset = await findAsset(client, workspaceId, portfolio.id, symbol);
      if (!asset) return { action: 'noop', params: {}, summary: '', reply: `No encontré ${symbol} en la cartera.` };
      return {
        action: 'portfolio_sell',
        params: {
          portfolio_id: portfolio.id,
          asset_id: asset.id,
          quantity: qty,
          price_cents: price.cents,
          currency: portfolio.currency
        },
        summary: `Venta de ${qty} ${symbol} a ${money(price.cents, portfolio.currency)} por unidad.`,
        reply: `Preparé la venta de ${qty} acciones de ${symbol} a ${money(price.cents, portfolio.currency)} cada una.`
      };
    }
  }

  if (
    matches(text, ['clasifica', 'clasificar', 'asigna', 'asignar']) &&
    matches(text, ['venta', 'compra']) &&
    (matches(text, ['producto']) || matches(text, ['como', 'al curso', 'a la membresia']))
  ) {
    const productName = extractAfter(text, ['producto', 'del producto', 'como', 'al curso', 'a la membresia']);
    if (!productName) return null;
    const product = await findOne(client, 'products', workspaceId, productName);
    if (!product) {
      return { action: 'noop', params: {}, summary: '', reply: `No encontré el producto “${productName}”. Revisa el nombre en Productos.` };
    }
    const buyer = extractBuyer(text) ?? extractAfter(text, ['venta de', 'compra de']);
    const { data: reviewSales } = await client
      .from('sales')
      .select('id,buyer_name,transaction_code,gross_cents,currency,sale_date')
      .eq('workspace_id', workspaceId)
      .eq('classification_status', 'review')
      .is('deleted_at', null)
      .order('sale_date', { ascending: false })
      .limit(30);
    const candidates = (reviewSales ?? []) as any[];
    const match = buyer
      ? candidates.find((sale) => String(sale.buyer_name ?? '').toLowerCase().includes(buyer.toLowerCase()))
      : candidates.length === 1 ? candidates[0] : null;
    if (!match) {
      return {
        action: 'noop',
        params: {},
        summary: '',
        reply: buyer
          ? `No encontré una venta en revisión de “${buyer}”. Indica el nombre del comprador tal como aparece en Ventas.`
          : candidates.length
            ? 'Hay varias ventas en revisión. Indica el nombre del comprador para clasificar la correcta.'
            : 'No hay ventas pendientes de clasificación.'
      };
    }
    return {
      action: 'classify_sale',
      params: { sale_id: match.id, product_id: product.id },
      summary: `Clasificar la venta de ${match.buyer_name ?? 'comprador'} como “${product.name}”.`,
      reply: `Preparé la clasificación de la venta de ${match.buyer_name ?? 'comprador'} como “${product.name}”.`
    };
  }

  if (matches(text, ['crea', 'crear', 'genera', 'generar', 'emite', 'emitir']) && matches(text, ['factura', 'cotizacion', 'cotización', 'recibo', 'contrato', 'documento'])) {
    const amount = extractAmount(text);
    if (!amount) return null;
    const kind = matches(text, ['cotizacion', 'cotización']) ? 'quote'
      : matches(text, ['recibo']) ? 'receipt'
        : matches(text, ['contrato']) ? 'contract' : 'invoice';
    const counterparty = extractAfter(text, ['para', 'a favor de', 'cliente', 'de']);
    if (!counterparty) return null;
    const currency = extractCurrency(text) ?? await workspaceCurrency(client, workspaceId);
    const label = kind === 'quote' ? 'cotización' : kind === 'receipt' ? 'recibo' : kind === 'contract' ? 'contrato' : 'factura';
    return {
      action: 'document',
      params: {
        kind,
        counterparty_name: counterparty,
        total_cents: amount.cents,
        currency,
        description: `${label[0].toUpperCase()}${label.slice(1)} interna`
      },
      summary: `${label[0].toUpperCase()}${label.slice(1)} de ${money(amount.cents, currency)} para ${counterparty}.`,
      reply: `Preparé una ${label} interna de ${money(amount.cents, currency)} para ${counterparty}.`
    };
  }

  if (matches(text, ['paga', 'pagar', 'abona', 'abonar']) && !matches(text, ['tarjeta', 'crédito', 'credito'])) {
    const beneficiary = extractAfter(text, [' para ', ' a '])?.split(/\s+(?:la|el|los|las)\s+/)[0].trim();
    if (beneficiary) {
      const { data } = await client.from('payables').select('id,beneficiary_name,amount_cents,paid_cents,currency,status').eq('workspace_id', workspaceId).in('status', ['pending', 'partial']).ilike('beneficiary_name', `%${beneficiary}%`).limit(1);
      const payable = (data ?? [])[0];
      if (payable) {
        const amount = extractAmount(text);
        const cents = amount?.cents ?? (Number(payable.amount_cents) - Number(payable.paid_cents));
        return {
          action: 'payable_payment',
          params: {
            payable_id: payable.id,
            amount_cents: cents,
            currency: payable.currency,
            reference: `ASIST-${Date.now()}`,
            requires_account: true
          },
          summary: `Pago de ${money(cents, payable.currency)} a ${payable.beneficiary_name}.`,
          reply: `Preparé un pago de ${money(cents, payable.currency)} a ${payable.beneficiary_name}. Debes confirmarlo y elegir la cuenta de pago.`
        };
      }
    }
  }

  return null;
}

/* ------------------------------- confirmation ----------------------------- */

async function confirmAction(client: any, userId: string, actionId: string, accountId: string | null) {
  const { data: action, error } = await client.from('assistant_actions')
    .update({ status: 'executing' })
    .eq('id', actionId)
    .eq('user_id', userId)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();
  if (error) return json({ error: error.message }, 500);
  if (!action) {
    const { data: existing, error: existingError } = await client.from('assistant_actions')
      .select('id, status')
      .eq('id', actionId)
      .eq('user_id', userId)
      .maybeSingle();
    if (existingError) return json({ error: existingError.message }, 500);
    if (!existing) return json({ error: 'Acción no encontrada.' }, 404);
    return json({
      error: existing.status === 'executing'
        ? 'La acción ya se está ejecutando.'
        : 'La acción ya fue procesada.'
    }, 409);
  }

  try {
    const result = await executeAction(client, action.workspace_id, action.action, action.params ?? {}, accountId);
    await client.from('assistant_actions').update({
      status: 'executed',
      result,
      executed_at: new Date().toISOString()
    }).eq('id', actionId).eq('status', 'executing');
    try {
      await client.rpc('log_security_event', {
        p_workspace: action.workspace_id,
        p_event: 'assistant.action',
        p_details: { action: action.action, result }
      });
    } catch {
      // The financial action already succeeded; audit logging must not turn it into a failure.
    }

    const reply = result?.reply ?? 'La operación se ejecutó correctamente.';
    if (action.thread_id) {
      await saveAssistantMessage(client, action.thread_id, action.workspace_id, userId, reply, result ?? {});
    }
    return json({ ok: true, reply, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await client.from('assistant_actions').update({ status: 'failed', result: { error: message } })
      .eq('id', actionId)
      .eq('status', 'executing');
    return json({ error: message }, 400);
  }
}

async function executeAction(client: any, workspaceId: string, action: string, params: Json, accountOverride: string | null): Promise<Json> {
  if (action === 'sale') {
    const { data, error } = await client.rpc('register_sale', {
      p_workspace: workspaceId,
      p_product_id: params.product_id,
      p_status: params.status ?? 'approved',
      p_gross_cents: params.gross_cents,
      p_currency: params.currency,
      p_fee_cents: 0,
      p_affiliate_cents: 0,
      p_source: params.source === 'hotmart' ? 'hotmart' : 'manual',
      p_external_id: null,
      p_transaction_code: null,
      p_buyer_name: params.buyer_name ?? null,
      p_buyer_email: null,
      p_coupon: null,
      p_installments: null,
      p_sale_date: new Date().toISOString(),
      p_funding_status: 'pending',
      p_raw: { assistant: true }
    });
    if (error) throw new Error(error.message);
    return { sale_id: data, reply: 'Venta registrada en el libro financiero.' };
  }

  if (action === 'expense') {
    const { data, error } = await client.rpc('create_expense', {
      p_workspace: workspaceId,
      p_description: params.description,
      p_amount_cents: params.amount_cents,
      p_currency: params.currency,
      p_kind: 'expense',
      p_account_id: null,
      p_partnership_id: null,
      p_product_id: null,
      p_category_id: params.category_id ?? null,
      p_paid_by: params.paid_by ?? 'operator',
      p_deductible: params.deductible !== false,
      p_incurred_at: new Date().toISOString(),
      p_receipt_path: null
    });
    if (error) throw new Error(error.message);
    return { expense_id: data, reply: 'Gasto registrado y auditado.' };
  }

  if (action === 'income') {
    if (!params.account_id) throw new Error('No hay una cuenta activa para registrar el ingreso.');
    const { data, error } = await client.rpc('register_movement', {
      p_workspace: workspaceId,
      p_account_id: params.account_id,
      p_direction: 'inflow',
      p_movement_type: params.movement_type ?? 'adjustment',
      p_amount_cents: params.amount_cents,
      p_description: params.description,
      p_category_id: null,
      p_occurred_at: new Date().toISOString()
    });
    if (error) throw new Error(error.message);
    return { entry_id: data, reply: 'Ingreso registrado en el libro financiero.' };
  }

  if (action === 'portfolio_buy' || action === 'portfolio_sell') {
    let assetId = params.asset_id as string | null;
    if (!assetId && action === 'portfolio_buy' && params.create_asset) {
      const { data, error } = await client.rpc('save_portfolio_asset', {
        p_workspace: workspaceId,
        p_portfolio: params.portfolio_id,
        p_symbol: params.symbol,
        p_name: params.name,
        p_exchange: null,
        p_currency: params.currency,
        p_price_cents: params.price_cents,
        p_id: null
      });
      if (error) throw new Error(error.message);
      assetId = data as string;
    }
    if (!assetId) throw new Error('Activo no encontrado.');
    const { data, error } = await client.rpc('register_portfolio_transaction', {
      p_workspace: workspaceId,
      p_portfolio: params.portfolio_id,
      p_asset: assetId,
      p_kind: action === 'portfolio_buy' ? 'buy' : 'sell',
      p_quantity: params.quantity,
      p_price_cents: params.price_cents,
      p_fee_cents: 0,
      p_amount_cents: 0,
      p_currency: params.currency,
      p_account: null,
      p_traded_at: new Date().toISOString(),
      p_notes: 'Registrado por el asistente',
      p_external_id: null
    });
    if (error) throw new Error(error.message);
    return { transaction_id: data, reply: 'Operación de cartera registrada. Actualiza el precio de mercado para valorar la posición.' };
  }

  if (action === 'classify_sale') {
    const { error } = await client.rpc('reassign_sale', {
      p_sale: params.sale_id,
      p_product: params.product_id
    });
    if (error) throw new Error(error.message);
    return { sale_id: params.sale_id, reply: 'Venta clasificada y vinculada al producto.' };
  }

  if (action === 'document') {
    const total = Number(params.total_cents ?? 0);
    const { data, error } = await client.from('documents').insert({
      workspace_id: workspaceId,
      kind: params.kind ?? 'invoice',
      counterparty_name: params.counterparty_name,
      issue_date: new Date().toISOString().slice(0, 10),
      status: 'issued',
      currency: params.currency,
      subtotal_cents: total,
      tax_cents: 0,
      total_cents: total,
      notes: 'Documento creado desde el asistente',
      line_items: [{
        description: params.description ?? 'Concepto',
        quantity: 1,
        unit_cents: total,
        total_cents: total
      }]
    }).select('id,number').single();
    if (error) throw new Error(error.message);
    return { document_id: data.id, number: data.number, reply: `Documento ${data.number} emitido.` };
  }

  if (action === 'payable_payment') {
    let account: any = null;
    if (accountOverride) {
      const { data } = await client.from('financial_accounts').select('id,name,currency')
        .eq('workspace_id', workspaceId).eq('id', accountOverride).eq('is_active', true).maybeSingle();
      account = data;
      if (!account) throw new Error('La cuenta seleccionada no está activa en este espacio.');
      if (account.currency !== params.currency) throw new Error(`La cuenta debe estar en ${params.currency}.`);
    } else {
      const { data: accounts } = await client.from('financial_accounts').select('id,name,currency')
        .eq('workspace_id', workspaceId).eq('is_active', true).eq('currency', params.currency).limit(1);
      account = (accounts ?? [])[0];
    }
    if (!account) throw new Error(`No hay una cuenta activa en ${params.currency}.`);
    const { data, error } = await client.rpc('pay_payable', {
      p_payable: params.payable_id,
      p_account: account.id,
      p_amount_cents: params.amount_cents,
      p_reference: params.reference,
      p_paid_at: new Date().toISOString(),
      p_method: 'bank',
      p_notes: 'Pago confirmado desde el asistente'
    });
    if (error) throw new Error(error.message);
    return { payment_id: data, reply: `Pago registrado desde la cuenta ${account.name}.` };
  }

  throw new Error(`Acción no soportada: ${action}`);
}

/* ---------------------------------- LLM ---------------------------------- */

async function answerWithLlm(client: any, workspaceId: string, message: string, context: string): Promise<string | null> {
  const admin = adminClient();
  const { data, error } = await admin.rpc('get_ai_credential', { p_workspace: workspaceId });
  const credential = Array.isArray(data) ? data[0] : data;
  if (error || !credential?.api_key) return null;

  const snapshot = await buildSnapshot(client, workspaceId);
  const endpoint = String(credential.endpoint ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${credential.api_key}`
      },
      body: JSON.stringify({
        model: credential.model,
        temperature: 0.2,
        max_tokens: 600,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `Contexto del espacio (JSON):\n${JSON.stringify(snapshot)}\n\nPantalla actual: ${context || 'desconocida'}\n\nPregunta: ${message}` }
        ]
      })
    });
    if (!response.ok) return null;
    const payload = await response.json();
    return payload?.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function buildSnapshot(client: any, workspaceId: string) {
  const range = monthRange(0);
  const [{ data: dashboard }, { data: accounts }, { data: positions }, { data: obligations }, { data: sales }] = await Promise.all([
    client.rpc('dashboard_summary', { p_workspace: workspaceId, p_from: range.from, p_to: range.to }),
    client.from('account_balances').select('name,currency,balance_cents').eq('workspace_id', workspaceId),
    client.from('portfolio_positions').select('symbol,quantity,market_value_cents,unrealized_cents,currency').eq('workspace_id', workspaceId),
    client.from('payment_obligations').select('beneficiary_name,pending_cents,currency,due_date').eq('workspace_id', workspaceId),
    client.from('sales').select('buyer_name,net_cents,currency,status,sale_date,products(name)').eq('workspace_id', workspaceId).is('deleted_at', null).order('sale_date', { ascending: false }).limit(8)
  ]);
  return { dashboard, accounts, positions, obligations, recent_sales: sales };
}

/* -------------------------------- helpers -------------------------------- */

function normalize(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function matches(text: string, needles: string[]): boolean {
  return needles.some((needle) => text.includes(normalize(needle)));
}

function monthRange(offset: number): { from: string; to: string } {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const to = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  return { from: iso(from), to: iso(to) };
}

function iso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function money(cents: unknown, currency: unknown): string {
  const value = Number(cents ?? 0) / 100;
  const code = String(currency ?? 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: code, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${code} ${value.toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
  }
}

function pct(bps: unknown): string {
  return `${(Number(bps ?? 0) / 100).toLocaleString('es-CO', { maximumFractionDigits: 1 })}%`;
}

function extractCurrency(text: string): string | null {
  if (matches(text, ['dolar', 'dolares', 'usd'])) return 'USD';
  if (matches(text, ['peso', 'pesos', 'cop', 'colombiano'])) return 'COP';
  if (matches(text, ['euro', 'euros', 'eur'])) return 'EUR';
  if (matches(text, ['peso mexicano', 'mxn'])) return 'MXN';
  return null;
}

function extractAmount(text: string): { cents: number } | null {
  const match = text.match(/(?:\$|usd|cop|eur)?\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]+(?:[.,][0-9]{1,2})?)\s*(mil|millon|millones)?/);
  if (!match) return null;
  let raw = match[1];
  let value: number;
  if (/[.,]/.test(raw) && /[.,][0-9]{3}(?:[.,][0-9]{3})*$/.test(raw) && !/[.,][0-9]{1,2}$/.test(raw)) {
    value = Number(raw.replace(/[.,]/g, ''));
  } else {
    const lastDot = raw.lastIndexOf('.');
    const lastComma = raw.lastIndexOf(',');
    if (lastDot !== -1 && lastComma !== -1) {
      const decimal = lastDot > lastComma ? '.' : ',';
      const thousands = decimal === '.' ? ',' : '.';
      raw = raw.split(thousands).join('').replace(decimal, '.');
    } else if (lastComma !== -1) {
      raw = raw.replace(',', '.');
    }
    value = Number(raw);
  }
  if (!Number.isFinite(value)) return null;
  if (match[2] === 'mil') value *= 1000;
  if (match[2] === 'millon' || match[2] === 'millones') value *= 1_000_000;
  return { cents: Math.round(value * 100) };
}

function extractAfter(text: string, markers: string[]): string | null {
  for (const marker of markers) {
    const index = text.indexOf(normalize(marker));
    if (index >= 0) {
      const rest = text.slice(index + marker.length).replace(/^(de|del|la|el|los|las)\s+/i, '').trim();
      const clean = rest.split(/[,.;]| para | con | por /)[0].trim();
      if (clean.length >= 2) return clean;
    }
  }
  return null;
}

function extractBuyer(text: string): string | null {
  const match = text.match(/(?:para|de)\s+([a-záéíóúñ]+(?:\s+[a-záéíóúñ]+)?)\s+(?:del|de)\s+producto/i);
  return match ? match[1].trim() : null;
}

function extractQuantity(text: string): number | null {
  const match = text.match(/([0-9]+(?:[.,][0-9]+)?)\s*(?:acciones|accion|unidades|participaciones)/);
  return match ? Number(match[1].replace(',', '.')) : null;
}

function extractPrice(text: string): { cents: number } | null {
  const match = text.match(/(?:a|por)\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]+(?:[.,][0-9]{1,2})?)\s*(?:dolares|dólares|usd|cop|pesos|euros)?(?:\s*cada|\s*por accion|\s*por acción)?/);
  if (!match) return null;
  const amount = extractAmount(match[1]);
  return amount;
}

function extractSymbol(text: string): string | null {
  const known = ['nvidia', 'nvda', 'apple', 'aapl', 'microsoft', 'msft', 'amazon', 'amzn', 'google', 'googl', 'meta', 'tesla', 'tsla'];
  for (const symbol of known) {
    if (text.includes(symbol)) return symbol === 'nvidia' ? 'NVDA' : symbol === 'apple' ? 'AAPL' : symbol === 'microsoft' ? 'MSFT' : symbol === 'amazon' ? 'AMZN' : symbol === 'google' ? 'GOOGL' : symbol === 'meta' ? 'META' : symbol === 'tesla' ? 'TSLA' : symbol.toUpperCase();
  }
  const match = text.match(/\b([A-Z]{2,5})\b/);
  return match ? match[1] : null;
}

async function findOne(client: any, table: string, workspaceId: string, needle: string) {
  const { data } = await client.from(table).select('*').eq('workspace_id', workspaceId).ilike('name', `%${needle}%`).limit(1);
  return (data ?? [])[0] ?? null;
}

async function firstPortfolio(client: any, workspaceId: string) {
  const { data } = await client.from('portfolios').select('*').eq('workspace_id', workspaceId).eq('is_active', true).order('created_at').limit(1);
  return (data ?? [])[0] ?? null;
}

async function workspaceCurrency(client: any, workspaceId: string) {
  const { data } = await client.from('workspaces').select('base_currency').eq('id', workspaceId).maybeSingle();
  return String(data?.base_currency ?? 'COP');
}

async function findAsset(client: any, workspaceId: string, portfolioId: string, symbol: string) {
  const { data } = await client.from('portfolio_assets').select('*').eq('workspace_id', workspaceId).eq('portfolio_id', portfolioId)
    .or(`symbol.eq.${symbol.toUpperCase()},name.ilike.%${symbol}%`).limit(1);
  return (data ?? [])[0] ?? null;
}
