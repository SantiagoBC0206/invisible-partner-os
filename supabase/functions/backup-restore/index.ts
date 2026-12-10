import { badRequest, handleOptions, json } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

const TAG = 'invisible-partner-os/v1';
const MAX_ROWS = 300_000;

const ID_TABLES = [
  'creators', 'partnerships', 'partnership_versions', 'products', 'expense_categories',
  'financial_accounts', 'portfolios', 'portfolio_assets', 'sales', 'expenses',
  'settlements', 'settlement_lines', 'ledger_entries', 'documents', 'payables',
  'payments', 'portfolio_transactions'
] as const;

function str(value: unknown, fallback = ''): string {
  return value === null || value === undefined ? fallback : String(value);
}

function nullable(value: unknown): string | null {
  return value === null || value === undefined || value === '' ? null : String(value);
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function clean<T extends Record<string, unknown>>(value: T): T {
  for (const key of Object.keys(value)) {
    if (value[key] === undefined) delete value[key];
  }
  return value;
}

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return badRequest('Método no permitido', 405);

  let user;
  try {
    const auth = await requireUser(req);
    user = auth.user;
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'No autorizado' }, 401);
  }

  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > 60 * 1024 * 1024) return badRequest('El respaldo supera el límite de 60 MB.', 413);

  let payload: { format?: string; tables?: Tables };
  try {
    payload = await req.json();
  } catch {
    return badRequest('El archivo no contiene JSON válido.');
  }
  if (payload.format !== TAG || !payload.tables || typeof payload.tables !== 'object') {
    return badRequest('El archivo no tiene el formato de respaldo de Invisible Partner OS.');
  }

  const tables: Tables = {};
  let totalRows = 0;
  for (const [name, rows] of Object.entries(payload.tables)) {
    if (!Array.isArray(rows)) continue;
    tables[name] = rows.filter((row): row is Row => Boolean(row) && typeof row === 'object' && !Array.isArray(row));
    totalRows += tables[name].length;
  }
  if (totalRows === 0) return badRequest('El respaldo no contiene registros para restaurar.');
  if (totalRows > MAX_ROWS) return badRequest(`El respaldo excede el límite de ${MAX_ROWS.toLocaleString('es-CO')} filas.`, 413);

  const source = tables.workspaces?.[0] ?? {};
  const admin = adminClient();

  const { data: privileged } = await admin
    .from('workspace_members')
    .select('role')
    .eq('user_id', user.id)
    .in('role', ['owner', 'admin'])
    .limit(1);
  if (!privileged?.length) {
    return json({ error: 'Solo propietarios o administradores pueden restaurar un respaldo.' }, 403);
  }

  const maps = new Map<string, Map<string, string>>();
  const mapId = (table: string, oldId: unknown): string | null => {
    if (oldId === null || oldId === undefined || oldId === '') return null;
    return maps.get(table)?.get(String(oldId)) ?? null;
  };
  const newId = () => crypto.randomUUID();

  // Reserve every identifier first so cross-table references can be remapped
  // before any row is written.
  for (const table of ID_TABLES) {
    const tableMap = new Map<string, string>();
    for (const row of tables[table] ?? []) {
      if (row.id) tableMap.set(String(row.id), newId());
    }
    maps.set(table, tableMap);
  }

  const baseCurrency = str(source.base_currency, 'COP').toUpperCase().slice(0, 3);
  if (!/^[A-Z]{3}$/.test(baseCurrency)) return badRequest('La moneda base del respaldo no es válida.');
  const workspaceName = `${str(source.name, 'Espacio restaurado').slice(0, 100)} · Restaurado`;

  let workspaceId: string | null = null;
  try {
    const { data: workspace, error: workspaceError } = await admin.from('workspaces').insert(clean({
      name: workspaceName,
      legal_name: nullable(source.legal_name),
      tax_id: nullable(source.tax_id),
      base_currency: baseCurrency,
      locale: str(source.locale, 'es-CO'),
      country: str(source.country, 'CO').slice(0, 2).toUpperCase(),
      timezone: str(source.timezone, 'America/Bogota'),
      brand_color: str(source.brand_color, '#10b981'),
      logo_url: nullable(source.logo_url),
      document_prefix: str(source.document_prefix, 'IPO').slice(0, 12),
      fiscal_year_start: Math.min(Math.max(num(source.fiscal_year_start, 1), 1), 12),
      notification_prefs: object(source.notification_prefs),
      created_by: user.id
    })).select('id').single();
    if (workspaceError || !workspace) throw new Error(workspaceError?.message ?? 'No se pudo crear el espacio restaurado.');
    workspaceId = workspace.id as string;

    const { error: memberError } = await admin.from('workspace_members').insert({
      workspace_id: workspaceId,
      user_id: user.id,
      role: 'owner'
    });
    if (memberError) throw new Error(memberError.message);

    const restored: Record<string, number> = {};
    const insertRows = async (table: string, rows: unknown[], build: (row: Row) => Record<string, unknown>) => {
      const prepared = rows.map((row) => build(row as Row));
      for (let i = 0; i < prepared.length; i += 400) {
        const chunk = prepared.slice(i, i + 400);
        const { error } = await admin.from(table).insert(chunk);
        if (error) throw new Error(`${table}: ${error.message}`);
      }
      restored[table] = (restored[table] ?? 0) + prepared.length;
    };

    if (tables.creators?.length) {
      await insertRows('creators', tables.creators, (row) => clean({
        id: mapId('creators', row.id),
        workspace_id: workspaceId,
        name: str(row.name, 'Creador restaurado'),
        email: nullable(row.email),
        phone: nullable(row.phone),
        country: nullable(row.country),
        tax_id: nullable(row.tax_id),
        socials: object(row.socials),
        status: str(row.status, 'active'),
        notes: nullable(row.notes),
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined
      }));
    }

    if (tables.partnerships?.length) {
      await insertRows('partnerships', tables.partnerships, (row) => clean({
        id: mapId('partnerships', row.id),
        workspace_id: workspaceId,
        creator_id: mapId('creators', row.creator_id),
        name: str(row.name, 'Asociación restaurada'),
        status: str(row.status, 'ended'),
        start_date: str(row.start_date, new Date().toISOString().slice(0, 10)),
        end_date: nullable(row.end_date),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        operator_share_bps: num(row.operator_share_bps, 4000),
        creator_share_bps: num(row.creator_share_bps, 6000),
        capital_operator_cents: num(row.capital_operator_cents),
        capital_creator_cents: num(row.capital_creator_cents),
        operator_capital_recovered_cents: num(row.operator_capital_recovered_cents),
        creator_capital_recovered_cents: num(row.creator_capital_recovered_cents),
        responsibilities: object(row.responsibilities),
        notes: nullable(row.notes),
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined
      }));
    }

    if (tables.partnership_versions?.length) {
      await insertRows('partnership_versions', tables.partnership_versions, (row) => clean({
        id: mapId('partnership_versions', row.id),
        workspace_id: workspaceId,
        partnership_id: mapId('partnerships', row.partnership_id),
        version: num(row.version, 1),
        effective_from: str(row.effective_from, new Date().toISOString().slice(0, 10)),
        operator_share_bps: num(row.operator_share_bps, 4000),
        creator_share_bps: num(row.creator_share_bps, 6000),
        deduct_expenses: bool(row.deduct_expenses, true),
        recover_capital: bool(row.recover_capital, true),
        distribution_priority: array(row.distribution_priority),
        terms: object(row.terms),
        notes: nullable(row.notes),
        is_current: bool(row.is_current, true),
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined
      }));
    }

    if (tables.products?.length) {
      await insertRows('products', tables.products, (row) => clean({
        id: mapId('products', row.id),
        workspace_id: workspaceId,
        partnership_id: mapId('partnerships', row.partnership_id),
        name: str(row.name, 'Producto restaurado'),
        kind: str(row.kind, 'other'),
        status: str(row.status, 'retired'),
        hotmart_product_id: nullable(row.hotmart_product_id),
        price_cents: row.price_cents === null || row.price_cents === undefined ? null : num(row.price_cents),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        operator_share_bps_override: row.operator_share_bps_override === null || row.operator_share_bps_override === undefined
          ? null : num(row.operator_share_bps_override),
        launch_date: nullable(row.launch_date),
        notes: nullable(row.notes),
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined
      }));
    }

    for (const [table, build] of [
      ['expense_categories', (row: Row) => clean({
        id: mapId('expense_categories', row.id),
        workspace_id: workspaceId,
        name: str(row.name, 'Categoría'),
        kind: str(row.kind, 'expense'),
        is_deductible: bool(row.is_deductible, true),
        color: nullable(row.color),
        created_at: nullable(row.created_at) ?? undefined
      })],
      ['financial_accounts', (row: Row) => clean({
        id: mapId('financial_accounts', row.id),
        workspace_id: workspaceId,
        name: str(row.name, 'Cuenta restaurada'),
        kind: str(row.kind, 'bank'),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        opening_balance_cents: num(row.opening_balance_cents),
        institution: nullable(row.institution),
        is_active: bool(row.is_active, true),
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined
      })],
      ['portfolios', (row: Row) => clean({
        id: mapId('portfolios', row.id),
        workspace_id: workspaceId,
        name: str(row.name, 'Cartera restaurada'),
        currency: str(row.currency, 'USD').slice(0, 3).toUpperCase(),
        broker: nullable(row.broker),
        notes: nullable(row.notes),
        is_active: bool(row.is_active, true),
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined
      })],
      ['portfolio_assets', (row: Row) => clean({
        id: mapId('portfolio_assets', row.id),
        workspace_id: workspaceId,
        portfolio_id: mapId('portfolios', row.portfolio_id),
        symbol: str(row.symbol, 'N/A').toUpperCase(),
        name: str(row.name, str(row.symbol, 'Activo')),
        exchange: nullable(row.exchange),
        currency: str(row.currency, 'USD').slice(0, 3).toUpperCase(),
        current_price_cents: num(row.current_price_cents),
        price_updated_at: nullable(row.price_updated_at),
        price_source: str(row.price_source, 'manual'),
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined
      })],
      ['sales', (row: Row) => clean({
        id: mapId('sales', row.id),
        workspace_id: workspaceId,
        product_id: mapId('products', row.product_id),
        partnership_id: mapId('partnerships', row.partnership_id),
        creator_id: mapId('creators', row.creator_id),
        source: str(row.source, 'other'),
        external_id: nullable(row.external_id),
        transaction_code: nullable(row.transaction_code),
        status: str(row.status, 'canceled'),
        classification_status: str(row.classification_status, 'classified'),
        hotmart_funding_status: str(row.hotmart_funding_status, 'pending'),
        buyer_name: nullable(row.buyer_name),
        buyer_email: nullable(row.buyer_email),
        gross_cents: num(row.gross_cents),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        fee_cents: num(row.fee_cents),
        affiliate_cents: num(row.affiliate_cents),
        coupon: nullable(row.coupon),
        installments: row.installments === null || row.installments === undefined ? null : num(row.installments),
        sale_date: nullable(row.sale_date) ?? undefined,
        approved_at: nullable(row.approved_at),
        refunded_at: nullable(row.refunded_at),
        refund_cents: num(row.refund_cents),
        settled_at: nullable(row.settled_at),
        withdrawn_at: nullable(row.withdrawn_at),
        banked_at: nullable(row.banked_at),
        raw: object(row.raw),
        review_reason: nullable(row.review_reason),
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined,
        deleted_at: nullable(row.deleted_at),
        void_reason: nullable(row.void_reason)
      })],
      ['expenses', (row: Row) => clean({
        id: mapId('expenses', row.id),
        workspace_id: workspaceId,
        partnership_id: mapId('partnerships', row.partnership_id),
        product_id: mapId('products', row.product_id),
        category_id: mapId('expense_categories', row.category_id),
        account_id: mapId('financial_accounts', row.account_id),
        kind: str(row.kind, 'expense'),
        description: str(row.description, 'Gasto restaurado'),
        amount_cents: num(row.amount_cents, 1),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        fx_rate: num(row.fx_rate, 1),
        paid_by: str(row.paid_by, 'operator'),
        deductible: bool(row.deductible, true),
        incurred_at: nullable(row.incurred_at) ?? undefined,
        // Storage objects are not part of the JSON export; a copied path would
        // point to a file that does not exist in the new workspace.
        receipt_path: null,
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined,
        voided_at: nullable(row.voided_at),
        void_reason: nullable(row.void_reason)
      })],
      ['settlements', (row: Row) => clean({
        id: mapId('settlements', row.id),
        workspace_id: workspaceId,
        partnership_id: mapId('partnerships', row.partnership_id),
        version_id: mapId('partnership_versions', row.version_id),
        period_start: str(row.period_start, new Date().toISOString().slice(0, 10)),
        period_end: str(row.period_end, new Date().toISOString().slice(0, 10)),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        gross_sales_cents: num(row.gross_sales_cents),
        refunds_cents: num(row.refunds_cents),
        fees_cents: num(row.fees_cents),
        net_sales_cents: num(row.net_sales_cents),
        deductible_expenses_cents: num(row.deductible_expenses_cents),
        capital_recovery_cents: num(row.capital_recovery_cents),
        operator_capital_recovery_cents: num(row.operator_capital_recovery_cents),
        creator_capital_recovery_cents: num(row.creator_capital_recovery_cents),
        distributable_cents: num(row.distributable_cents),
        operator_share_cents: num(row.operator_share_cents),
        creator_share_cents: num(row.creator_share_cents),
        operator_expenses_paid_cents: num(row.operator_expenses_paid_cents),
        creator_expenses_paid_cents: num(row.creator_expenses_paid_cents),
        operator_total_cents: num(row.operator_total_cents),
        creator_total_cents: num(row.creator_total_cents),
        status: str(row.status, 'void'),
        calculation: object(row.calculation),
        approved_by: user.id,
        approved_at: nullable(row.approved_at),
        paid_at: nullable(row.paid_at),
        paid_account_id: mapId('financial_accounts', row.paid_account_id),
        payment_reference: nullable(row.payment_reference),
        notes: nullable(row.notes),
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined
      })]
    ] as const) {
      const rows = tables[table] ?? [];
      if (rows.length) await insertRows(table, rows, build);
    }

    if (tables.settlement_lines?.length) {
      await insertRows('settlement_lines', tables.settlement_lines, (row) => clean({
        id: mapId('settlement_lines', row.id),
        settlement_id: mapId('settlements', row.settlement_id),
        product_id: mapId('products', row.product_id),
        product_name: str(row.product_name, 'Producto'),
        operator_share_bps: num(row.operator_share_bps, 4000),
        gross_cents: num(row.gross_cents),
        refunds_cents: num(row.refunds_cents),
        fees_cents: num(row.fees_cents),
        net_cents: num(row.net_cents),
        distributable_cents: num(row.distributable_cents),
        operator_cents: num(row.operator_cents),
        creator_cents: num(row.creator_cents),
        created_at: nullable(row.created_at) ?? undefined
      }));
    }

    const referenceId = (row: Row): string | null => {
      switch (str(row.reference_type)) {
        case 'sale': return mapId('sales', row.reference_id);
        case 'settlement': return mapId('settlements', row.reference_id);
        case 'expense': return mapId('expenses', row.reference_id);
        case 'payment': return mapId('payments', row.reference_id);
        case 'portfolio_txn': return mapId('portfolio_transactions', row.reference_id);
        default: return null;
      }
    };

    if (tables.ledger_entries?.length) {
      await insertRows('ledger_entries', tables.ledger_entries, (row) => clean({
        id: mapId('ledger_entries', row.id),
        workspace_id: workspaceId,
        account_id: mapId('financial_accounts', row.account_id),
        direction: str(row.direction, 'inflow'),
        movement_type: str(row.movement_type, 'adjustment'),
        amount_cents: num(row.amount_cents, 1),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        fx_rate: num(row.fx_rate, 1),
        base_amount_cents: num(row.base_amount_cents, 1),
        base_currency: str(row.base_currency, baseCurrency).slice(0, 3).toUpperCase(),
        category_id: mapId('expense_categories', row.category_id),
        description: str(row.description, 'Movimiento restaurado'),
        reference_type: nullable(row.reference_type),
        reference_id: referenceId(row),
        transfer_group_id: nullable(row.transfer_group_id),
        reverses_entry_id: mapId('ledger_entries', row.reverses_entry_id),
        occurred_at: nullable(row.occurred_at) ?? undefined,
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined
      }));
    }

    if (tables.documents?.length) {
      await insertRows('documents', tables.documents, (row) => {
        const entityType = str(row.entity_type);
        const entityId = entityType === 'settlement' ? mapId('settlements', row.entity_id)
          : entityType === 'sale' ? mapId('sales', row.entity_id)
            : entityType === 'creator' ? mapId('creators', row.entity_id)
              : entityType === 'product' ? mapId('products', row.entity_id)
                : entityType === 'payment' ? mapId('payments', row.entity_id)
                  : entityType === 'portfolio_transaction' ? mapId('portfolio_transactions', row.entity_id) : null;
        return clean({
          id: mapId('documents', row.id),
          workspace_id: workspaceId,
          kind: str(row.kind, 'other'),
          number: null,
          entity_type: nullable(row.entity_type),
          entity_id: entityId,
          counterparty_name: nullable(row.counterparty_name),
          counterparty_tax_id: nullable(row.counterparty_tax_id),
          issue_date: str(row.issue_date, new Date().toISOString().slice(0, 10)),
          due_date: nullable(row.due_date),
          status: str(row.status, 'issued'),
          currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
          subtotal_cents: num(row.subtotal_cents),
          tax_cents: num(row.tax_cents),
          total_cents: num(row.total_cents),
          notes: nullable(row.notes),
          line_items: array(row.line_items),
          storage_path: nullable(row.storage_path),
          created_by: user.id,
          created_at: nullable(row.created_at) ?? undefined,
          updated_at: nullable(row.updated_at) ?? undefined
        });
      });
    }

    if (tables.payables?.length) {
      await insertRows('payables', tables.payables, (row) => clean({
        id: mapId('payables', row.id),
        workspace_id: workspaceId,
        beneficiary_type: str(row.beneficiary_type, 'third_party'),
        beneficiary_name: str(row.beneficiary_name, 'Beneficiario'),
        creator_id: mapId('creators', row.creator_id),
        description: str(row.description, 'Obligación restaurada'),
        amount_cents: num(row.amount_cents, 1),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        due_date: nullable(row.due_date),
        status: str(row.status, 'pending'),
        paid_cents: num(row.paid_cents),
        notes: nullable(row.notes),
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined,
        updated_at: nullable(row.updated_at) ?? undefined
      }));
    }

    if (tables.payments?.length) {
      await insertRows('payments', tables.payments, (row) => clean({
        id: mapId('payments', row.id),
        workspace_id: workspaceId,
        payable_id: mapId('payables', row.payable_id),
        settlement_id: mapId('settlements', row.settlement_id),
        source: str(row.source, 'manual'),
        beneficiary_type: str(row.beneficiary_type, 'third_party'),
        beneficiary_name: str(row.beneficiary_name, 'Beneficiario'),
        amount_cents: num(row.amount_cents, 1),
        currency: str(row.currency, baseCurrency).slice(0, 3).toUpperCase(),
        account_id: mapId('financial_accounts', row.account_id),
        paid_at: nullable(row.paid_at) ?? undefined,
        method: str(row.method, 'bank'),
        reference: nullable(row.reference),
        notes: nullable(row.notes),
        status: str(row.status, 'posted'),
        ledger_entry_id: mapId('ledger_entries', row.ledger_entry_id),
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined
      }));
    }

    if (tables.portfolio_transactions?.length) {
      await insertRows('portfolio_transactions', tables.portfolio_transactions, (row) => clean({
        id: mapId('portfolio_transactions', row.id),
        workspace_id: workspaceId,
        portfolio_id: mapId('portfolios', row.portfolio_id),
        asset_id: mapId('portfolio_assets', row.asset_id),
        kind: str(row.kind, 'buy'),
        quantity: num(row.quantity),
        price_cents: num(row.price_cents),
        fee_cents: num(row.fee_cents),
        amount_cents: num(row.amount_cents),
        currency: str(row.currency, 'USD').slice(0, 3).toUpperCase(),
        account_id: mapId('financial_accounts', row.account_id),
        ledger_entry_id: mapId('ledger_entries', row.ledger_entry_id),
        traded_at: nullable(row.traded_at) ?? undefined,
        notes: nullable(row.notes),
        external_id: nullable(row.external_id),
        voided_at: nullable(row.voided_at),
        void_reason: nullable(row.void_reason),
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined
      }));
    }

    if (tables.expenses?.length) {
      for (const row of tables.expenses) {
        const ledgerId = mapId('ledger_entries', row.ledger_entry_id);
        if (!ledgerId) continue;
        const { error } = await admin.from('expenses')
          .update({ ledger_entry_id: ledgerId })
          .eq('workspace_id', workspaceId)
          .eq('id', mapId('expenses', row.id));
        if (error) throw new Error(`expenses (vínculo contable): ${error.message}`);
      }
    }

    if (tables.fx_rates?.length) {
      await insertRows('fx_rates', tables.fx_rates, (row) => clean({
        id: mapId('fx_rates', row.id),
        workspace_id: workspaceId,
        base_currency: str(row.base_currency, 'USD').slice(0, 3).toUpperCase(),
        quote_currency: str(row.quote_currency, baseCurrency).slice(0, 3).toUpperCase(),
        rate: num(row.rate, 1),
        source: str(row.source, 'manual'),
        effective_date: str(row.effective_date, new Date().toISOString().slice(0, 10)),
        created_by: user.id,
        created_at: nullable(row.created_at) ?? undefined
      }));
    }

    if (tables.app_settings?.length) {
      await insertRows('app_settings', tables.app_settings, (row) => clean({
        workspace_id: workspaceId,
        key: str(row.key, crypto.randomUUID()),
        value: object(row.value),
        updated_at: nullable(row.updated_at) ?? undefined,
        updated_by: user.id
      }));
    }

    await admin.from('security_events').insert({
      workspace_id: workspaceId,
      actor_id: user.id,
      event: 'backup.restore',
      severity: 'info',
      details: { rows: totalRows, restored }
    });

    return json({
      ok: true,
      workspace_id: workspaceId,
      restored,
      warnings: [
        'Se creó un espacio nuevo. El espacio original no se modificó.',
        'Los miembros del equipo no se restauran: vuelve a invitarlos desde Configuración.',
        'Las credenciales de Hotmart, claves de IA y registros de auditoría no se incluyen por seguridad.',
        'Los archivos adjuntos de comprobantes no se copian; vuelve a subirlos si los necesitas.'
      ]
    });
  } catch (err) {
    if (workspaceId) {
      try {
        await admin.from('workspaces').delete().eq('id', workspaceId);
      } catch {
        // The original error is more useful than a cleanup failure.
      }
    }
    return json({ error: err instanceof Error ? err.message : 'No se pudo restaurar el respaldo.' }, 500);
  }
});
