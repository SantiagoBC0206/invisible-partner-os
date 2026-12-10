import { supabase } from './supabase';
import type {
  AccountBalance, AppSettingsRow, AuditEntry, BusinessDocument, Creator, DashboardSummary, Expense,
  ExpenseCategory, FinancialAccount, FxRate, LedgerEntry, Membership, Partnership, PartnershipVersion,
  Product, Sale, SaleStatus, Settlement, SettlementLine, SettlementPreview, SyncRun, Workspace,
  Portfolio, PortfolioAsset, PortfolioPosition, PortfolioTransaction, PortfolioTransactionKind,
  Payable, Payment, PaymentObligation, HotmartConnection, AiStatus, FxRateStatus
} from '@/types/models';

function unwrap<T>(data: unknown, error: { message: string } | null): T {
  if (error) throw new Error(error.message);
  return data as T;
}

/* ------------------------------- Workspace -------------------------------- */
export async function fetchMemberships(userId: string): Promise<Membership[]> {
  const { data, error } = await supabase
    .from('workspace_members')
    .select('workspace_id, user_id, role, workspaces(id, name, base_currency)')
    .eq('user_id', userId)
    .order('created_at');
  return unwrap<Membership[]>(data, error);
}

export async function createWorkspace(name: string, baseCurrency: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_workspace', { p_name: name, p_base_currency: baseCurrency });
  return unwrap<string>(data, error);
}

export async function fetchWorkspace(workspaceId: string): Promise<Workspace> {
  const { data, error } = await supabase.from('workspaces').select('*').eq('id', workspaceId).single();
  return unwrap<Workspace>(data, error);
}

export async function updateWorkspace(workspaceId: string, patch: Partial<Workspace>): Promise<void> {
  const { error } = await supabase.from('workspaces').update(patch).eq('id', workspaceId);
  if (error) throw new Error(error.message);
}

export async function fetchMembers(workspaceId: string) {
  const { data, error } = await supabase
    .from('workspace_members')
    .select('user_id, role, created_at')
    .eq('workspace_id', workspaceId);
  const members = unwrap<{ user_id: string; role: string; created_at: string }[]>(data, error);
  if (members.length === 0) return [];
  const { data: profiles, error: profileError } = await supabase
    .from('profiles')
    .select('id, full_name, email')
    .in('id', members.map((m) => m.user_id));
  if (profileError) throw new Error(profileError.message);
  return members.map((member) => ({
    ...member,
    profile: (profiles ?? []).find((p) => p.id === member.user_id) ?? null
  }));
}

export async function inviteMember(workspaceId: string, email: string, role: string) {
  const { data, error } = await supabase.functions.invoke('admin-invite', {
    body: { workspace_id: workspaceId, email, role }
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data as { ok: boolean; invited: boolean };
}

/* -------------------------------- Creators -------------------------------- */
export async function fetchCreators(workspaceId: string): Promise<Creator[]> {
  const { data, error } = await supabase.from('creators').select('*').eq('workspace_id', workspaceId).order('name');
  return unwrap<Creator[]>(data, error);
}

export async function fetchCreator(id: string): Promise<Creator> {
  const { data, error } = await supabase.from('creators').select('*').eq('id', id).single();
  return unwrap<Creator>(data, error);
}

export async function saveCreator(workspaceId: string, values: Partial<Creator> & { name: string }, id?: string) {
  if (id) {
    const { error } = await supabase.from('creators').update(values).eq('id', id);
    if (error) throw new Error(error.message);
    return id;
  }
  const { data, error } = await supabase.from('creators').insert({ ...values, workspace_id: workspaceId }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/* ------------------------------ Partnerships ------------------------------ */
export async function fetchPartnerships(workspaceId: string): Promise<Partnership[]> {
  const { data, error } = await supabase
    .from('partnerships')
    .select('*, creators(id, name)')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });
  return unwrap<Partnership[]>(data, error);
}

export async function fetchPartnership(id: string): Promise<Partnership> {
  const { data, error } = await supabase.from('partnerships').select('*, creators(id, name)').eq('id', id).single();
  return unwrap<Partnership>(data, error);
}

export async function savePartnership(
  workspaceId: string,
  values: Partial<Partnership> & { name: string; creator_id: string },
  id?: string
) {
  if (id) {
    const { error } = await supabase.from('partnerships').update(values).eq('id', id);
    if (error) throw new Error(error.message);
    return id;
  }
  const { data, error } = await supabase.from('partnerships').insert({ ...values, workspace_id: workspaceId }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function fetchPartnershipVersions(partnershipId: string): Promise<PartnershipVersion[]> {
  const { data, error } = await supabase
    .from('partnership_versions')
    .select('*')
    .eq('partnership_id', partnershipId)
    .order('version', { ascending: false });
  return unwrap<PartnershipVersion[]>(data, error);
}

export async function addPartnershipVersion(input: {
  partnershipId: string; effectiveFrom: string; operatorBps: number; creatorBps: number;
  deductExpenses: boolean; recoverCapital: boolean; terms?: Record<string, unknown>; notes?: string;
}) {
  const { data, error } = await supabase.rpc('add_partnership_version', {
    p_partnership: input.partnershipId,
    p_effective_from: input.effectiveFrom,
    p_operator_bps: input.operatorBps,
    p_creator_bps: input.creatorBps,
    p_deduct_expenses: input.deductExpenses,
    p_recover_capital: input.recoverCapital,
    p_terms: input.terms ?? {},
    p_notes: input.notes ?? null
  });
  return unwrap<string>(data, error);
}

/* -------------------------------- Products -------------------------------- */
export async function fetchProducts(workspaceId: string): Promise<Product[]> {
  const { data, error } = await supabase
    .from('products')
    .select('*, partnerships(id, name)')
    .eq('workspace_id', workspaceId)
    .order('name');
  return unwrap<Product[]>(data, error);
}

export async function saveProduct(workspaceId: string, values: Partial<Product> & { name: string }, id?: string) {
  if (id) {
    const { error } = await supabase.from('products').update(values).eq('id', id);
    if (error) throw new Error(error.message);
    return id;
  }
  const { data, error } = await supabase.from('products').insert({ ...values, workspace_id: workspaceId }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/* --------------------------------- Sales ---------------------------------- */
export async function fetchSales(workspaceId: string, filters?: {
  from?: string; to?: string; status?: SaleStatus | 'all'; partnershipId?: string; reviewOnly?: boolean;
}): Promise<Sale[]> {
  let query = supabase
    .from('sales')
    .select('*, products(id, name), partnerships(id, name)')
    .eq('workspace_id', workspaceId)
    .is('deleted_at', null)
    .order('sale_date', { ascending: false })
    .limit(500);

  if (filters?.from) query = query.gte('sale_date', `${filters.from}T00:00:00`);
  if (filters?.to) query = query.lte('sale_date', `${filters.to}T23:59:59`);
  if (filters?.status && filters.status !== 'all') query = query.eq('status', filters.status);
  if (filters?.partnershipId) query = query.eq('partnership_id', filters.partnershipId);
  if (filters?.reviewOnly) query = query.eq('classification_status', 'review');

  const { data, error } = await query;
  return unwrap<Sale[]>(data, error);
}

export async function registerSale(input: {
  workspaceId: string; productId: string; status: SaleStatus; grossCents: number; currency: string;
  feeCents?: number; affiliateCents?: number; buyerName?: string; buyerEmail?: string;
  coupon?: string; installments?: number; saleDate?: string; source?: 'manual' | 'other';
}) {
  const { data, error } = await supabase.rpc('register_sale', {
    p_workspace: input.workspaceId,
    p_product_id: input.productId,
    p_status: input.status,
    p_gross_cents: input.grossCents,
    p_currency: input.currency,
    p_fee_cents: input.feeCents ?? 0,
    p_affiliate_cents: input.affiliateCents ?? 0,
    p_source: input.source ?? 'manual',
    p_external_id: null,
    p_transaction_code: null,
    p_buyer_name: input.buyerName ?? null,
    p_buyer_email: input.buyerEmail ?? null,
    p_coupon: input.coupon ?? null,
    p_installments: input.installments ?? null,
    p_sale_date: input.saleDate ?? new Date().toISOString(),
    p_funding_status: 'pending',
    p_raw: {}
  });
  return unwrap<string>(data, error);
}

export async function updateSaleStatus(saleId: string, status: SaleStatus) {
  const { error } = await supabase.rpc('update_sale_status', { p_sale: saleId, p_status: status });
  if (error) throw new Error(error.message);
}

export async function registerSaleRefund(input: {
  saleId: string; amountCents: number; reason?: string | null;
  accountId?: string | null; refundedAt?: string;
}) {
  const { data, error } = await supabase.rpc('register_sale_refund', {
    p_sale: input.saleId,
    p_amount_cents: input.amountCents,
    p_reason: input.reason ?? null,
    p_account: input.accountId ?? null,
    p_refunded_at: input.refundedAt ?? new Date().toISOString()
  });
  return unwrap<string>(data, error);
}

export async function recordPartialRefund(saleId: string, cumulativeRefundCents: number) {
  const { error } = await supabase.rpc('record_partial_refund', {
    p_sale: saleId,
    p_refund_cents: cumulativeRefundCents
  });
  if (error) throw new Error(error.message);
}

export async function updateSaleFunding(
  saleId: string,
  status: 'pending' | 'settled' | 'withdrawn' | 'banked',
  date?: string
) {
  const { error } = await supabase.rpc('update_sale_funding', {
    p_sale: saleId,
    p_status: status,
    p_date: date ?? new Date().toISOString()
  });
  if (error) throw new Error(error.message);
}

export async function seedDemo(workspaceId: string) {
  const { data, error } = await supabase.rpc('seed_demo_data', { p_workspace: workspaceId });
  return unwrap<{ creators: number; partnerships: number; products: number; sales: number; refunds: number; expenses: number; settlement_id: string; currency: string }>(data, error);
}

export async function reassignSale(saleId: string, productId: string) {
  const { error } = await supabase.rpc('reassign_sale', { p_sale: saleId, p_product: productId });
  if (error) throw new Error(error.message);
}

export async function importSales(workspaceId: string, rows: Record<string, unknown>[]) {
  const { data, error } = await supabase.rpc('import_sales', { p_workspace: workspaceId, p_rows: rows });
  return unwrap<{ imported: number; failed: number; skipped: number; errors: { row: unknown; error: string }[] }>(data, error);
}

/* --------------------------------- Finance -------------------------------- */
export async function fetchAccounts(workspaceId: string): Promise<AccountBalance[]> {
  const { data, error } = await supabase
    .from('account_balances')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  return unwrap<AccountBalance[]>(data, error);
}

export async function saveAccount(workspaceId: string, values: Partial<FinancialAccount> & { name: string; currency: string }, id?: string) {
  if (id) {
    const { error } = await supabase.from('financial_accounts').update(values).eq('id', id);
    if (error) throw new Error(error.message);
    return id;
  }
  const { data, error } = await supabase.from('financial_accounts').insert({ ...values, workspace_id: workspaceId }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function fetchCategories(workspaceId: string): Promise<ExpenseCategory[]> {
  const { data, error } = await supabase
    .from('expense_categories')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  return unwrap<ExpenseCategory[]>(data, error);
}

export async function fetchLedger(workspaceId: string, limit = 400): Promise<LedgerEntry[]> {
  const { data, error } = await supabase
    .from('ledger_entries')
    .select('*, financial_accounts(name), expense_categories(name, color)')
    .eq('workspace_id', workspaceId)
    .order('occurred_at', { ascending: false })
    .limit(limit);
  return unwrap<LedgerEntry[]>(data, error);
}

export async function fetchExpenses(workspaceId: string, limit = 300): Promise<Expense[]> {
  const { data, error } = await supabase
    .from('expenses')
    .select('*, expense_categories(name, color), partnerships(name)')
    .eq('workspace_id', workspaceId)
    .is('voided_at', null)
    .order('incurred_at', { ascending: false })
    .limit(limit);
  return unwrap<Expense[]>(data, error);
}

export async function createExpense(input: {
  workspaceId: string; description: string; amountCents: number; currency: string;
  kind: 'expense' | 'income' | 'investment'; accountId?: string | null; partnershipId?: string | null;
  productId?: string | null; categoryId?: string | null; paidBy: 'operator' | 'creator' | 'shared';
  deductible: boolean; incurredAt?: string; receiptPath?: string | null; operationId?: string;
}) {
  const { data, error } = await supabase.rpc('create_expense', {
    p_workspace: input.workspaceId,
    p_description: input.description,
    p_amount_cents: input.amountCents,
    p_currency: input.currency,
    p_kind: input.kind,
    p_account_id: input.accountId ?? null,
    p_partnership_id: input.partnershipId ?? null,
    p_product_id: input.productId ?? null,
    p_category_id: input.categoryId ?? null,
    p_paid_by: input.paidBy,
    p_deductible: input.deductible,
    p_incurred_at: input.incurredAt ?? new Date().toISOString(),
    p_receipt_path: input.receiptPath ?? null,
    p_operation_id: input.operationId ?? null
  });
  return unwrap<string>(data, error);
}

export async function uploadReceipt(workspaceId: string, file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const path = `${workspaceId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('receipts').upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    upsert: false
  });
  if (error) throw new Error(`No se pudo subir el comprobante: ${error.message}`);
  return path;
}

export async function receiptUrl(path: string) {
  const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path, 60 * 10);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export async function registerMovement(input: {
  workspaceId: string; accountId: string; direction: 'inflow' | 'outflow'; movementType: string;
  amountCents: number; description: string; categoryId?: string | null; occurredAt?: string; operationId?: string;
}) {
  const { data, error } = await supabase.rpc('register_movement', {
    p_workspace: input.workspaceId,
    p_account_id: input.accountId,
    p_direction: input.direction,
    p_movement_type: input.movementType,
    p_amount_cents: input.amountCents,
    p_description: input.description,
    p_category_id: input.categoryId ?? null,
    p_occurred_at: input.occurredAt ?? new Date().toISOString(),
    p_operation_id: input.operationId ?? null
  });
  return unwrap<string>(data, error);
}

export async function createTransfer(input: {
  workspaceId: string; fromAccount: string; toAccount: string; amountCents: number;
  rate: number; occurredAt?: string; description: string;
}) {
  const { data, error } = await supabase.rpc('post_transfer', {
    p_workspace: input.workspaceId,
    p_from_account: input.fromAccount,
    p_to_account: input.toAccount,
    p_amount_cents: input.amountCents,
    p_rate: input.rate,
    p_occurred_at: input.occurredAt ?? new Date().toISOString(),
    p_description: input.description
  });
  return unwrap<string>(data, error);
}

export async function reverseEntry(entryId: string, reason: string) {
  const { data, error } = await supabase.rpc('reverse_ledger_entry', { p_entry: entryId, p_reason: reason });
  return unwrap<string>(data, error);
}

/* ------------------------------- Settlements ------------------------------ */
export async function fetchSettlements(workspaceId: string): Promise<Settlement[]> {
  const { data, error } = await supabase
    .from('settlements')
    .select('*, partnerships(id, name)')
    .eq('workspace_id', workspaceId)
    .order('period_end', { ascending: false });
  return unwrap<Settlement[]>(data, error);
}

export async function fetchSettlement(id: string): Promise<Settlement> {
  const { data, error } = await supabase.from('settlements').select('*, partnerships(id, name)').eq('id', id).single();
  return unwrap<Settlement>(data, error);
}

export async function fetchSettlementLines(id: string): Promise<SettlementLine[]> {
  const { data, error } = await supabase.from('settlement_lines').select('*').eq('settlement_id', id).order('creator_cents', { ascending: false });
  return unwrap<SettlementLine[]>(data, error);
}

export async function previewSettlement(partnershipId: string, from: string, to: string): Promise<SettlementPreview> {
  const { data, error } = await supabase.rpc('settlement_preview', { p_partnership: partnershipId, p_from: from, p_to: to });
  return unwrap<SettlementPreview>(data, error);
}

export async function createSettlement(partnershipId: string, from: string, to: string, notes?: string) {
  const { data, error } = await supabase.rpc('create_settlement', {
    p_partnership: partnershipId, p_from: from, p_to: to, p_notes: notes ?? null
  });
  return unwrap<string>(data, error);
}

export async function approveSettlement(id: string) {
  const { error } = await supabase.rpc('approve_settlement', { p_id: id });
  if (error) throw new Error(error.message);
}

export async function paySettlement(id: string, accountId: string, reference: string, paidAt?: string) {
  const { error } = await supabase.rpc('pay_settlement', {
    p_id: id, p_account: accountId, p_reference: reference, p_paid_at: paidAt ?? new Date().toISOString()
  });
  if (error) throw new Error(error.message);
}

export async function voidSettlement(id: string, reason: string) {
  const { error } = await supabase.rpc('void_settlement', { p_id: id, p_reason: reason });
  if (error) throw new Error(error.message);
}

/* ---------------------------------- FX ------------------------------------ */
export async function fetchFxRates(workspaceId: string): Promise<FxRate[]> {
  const { data, error } = await supabase
    .from('fx_rates')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('effective_date', { ascending: false });
  return unwrap<FxRate[]>(data, error);
}

export async function saveFxRate(input: {
  workspaceId: string; baseCurrency: string; quoteCurrency: string; rate: number;
  source: 'trm' | 'bank' | 'manual' | 'hotmart' | 'market'; effectiveDate: string;
}) {
  const { data, error } = await supabase.from('fx_rates').upsert({
    workspace_id: input.workspaceId,
    base_currency: input.baseCurrency,
    quote_currency: input.quoteCurrency,
    rate: input.rate,
    source: input.source,
    effective_date: input.effectiveDate
  }, { onConflict: 'workspace_id,base_currency,quote_currency,source,effective_date' }).select('id').single();
  return unwrap<string>(data?.id, error);
}

export async function deleteFxRate(id: string) {
  const { error } = await supabase.from('fx_rates').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function syncTrm(workspaceId: string) {
  const { data, error } = await supabase.functions.invoke('fx-rates', { body: { workspace_id: workspaceId } });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data as {
    rate: number;
    effective_date: string;
    source: 'trm' | 'market';
    trm: { rate: number; effective_date: string; source: 'trm' } | null;
    rates: { base: string; quote: string; rate: number; source: string; effective_date: string }[];
    warnings: string[];
  };
}

/* -------------------------------- Documents ------------------------------- */
export async function fetchDocuments(workspaceId: string): Promise<BusinessDocument[]> {
  const { data, error } = await supabase
    .from('documents')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('issue_date', { ascending: false });
  return unwrap<BusinessDocument[]>(data, error);
}

export async function fetchDocument(id: string): Promise<BusinessDocument> {
  const { data, error } = await supabase.from('documents').select('*').eq('id', id).single();
  return unwrap<BusinessDocument>(data, error);
}

export async function saveDocument(workspaceId: string, values: Partial<BusinessDocument>, id?: string) {
  if (id) {
    const { error } = await supabase.from('documents').update(values).eq('id', id);
    if (error) throw new Error(error.message);
    return id;
  }
  const { data, error } = await supabase
    .from('documents')
    .insert({ kind: 'other', ...values, workspace_id: workspaceId })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/* --------------------------------- Insights ------------------------------- */
export async function fetchDashboard(workspaceId: string, from: string, to: string): Promise<DashboardSummary> {
  const { data, error } = await supabase.rpc('dashboard_summary', { p_workspace: workspaceId, p_from: from, p_to: to });
  return unwrap<DashboardSummary>(data, error);
}

export async function fetchAudit(workspaceId: string, limit = 60): Promise<AuditEntry[]> {
  const { data, error } = await supabase
    .from('audit_log')
    .select('id, workspace_id, actor_id, action, entity_type, entity_id, created_at')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(limit);
  return unwrap<AuditEntry[]>(data, error);
}

export async function fetchSyncRuns(workspaceId: string): Promise<SyncRun[]> {
  const { data, error } = await supabase
    .from('sync_runs')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('started_at', { ascending: false })
    .limit(20);
  return unwrap<SyncRun[]>(data, error);
}

export async function runHotmartSync(workspaceId: string, from: string, to: string, connectionId?: string | null) {
  const { data, error } = await supabase.functions.invoke('hotmart-sync', {
    body: { workspace_id: workspaceId, from, to, connection_id: connectionId ?? null }
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data as { seen: number; imported: number; skipped: number; failed: number };
}

/* --------------------------------- Settings -------------------------------- */
export async function fetchSetting<T>(workspaceId: string, key: string): Promise<T | null> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('key', key)
    .maybeSingle();
  const row = unwrap<AppSettingsRow | null>(data, error);
  return (row?.value as T) ?? null;
}

export async function saveSetting(workspaceId: string, key: string, value: Record<string, unknown>) {
  const { error } = await supabase.from('app_settings').upsert({
    workspace_id: workspaceId, key, value, updated_at: new Date().toISOString()
  }, { onConflict: 'workspace_id,key' });
  if (error) throw new Error(error.message);
}

/* ---------------------------------- Backup -------------------------------- */
export async function downloadBackup(workspaceId: string) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesión expirada.');
  const base = import.meta.env.VITE_SUPABASE_URL as string;
  const res = await fetch(`${base}/functions/v1/backup-export?ws=${workspaceId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? 'No se pudo generar el respaldo.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `invisible-partner-os-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function restoreBackup(file: File) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesión expirada.');
  const text = await file.text();
  const parsed = JSON.parse(text) as { format?: string; tables?: Record<string, unknown[]> };
  if (parsed.format !== 'invisible-partner-os/v1' || !parsed.tables) {
    throw new Error('El archivo no tiene el formato de respaldo de Invisible Partner OS.');
  }
  const base = import.meta.env.VITE_SUPABASE_URL as string;
  const res = await fetch(`${base}/functions/v1/backup-restore`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: text
  });
  const body = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(body.error ?? 'No se pudo restaurar el respaldo.');
  return body as { ok: boolean; workspace_id: string; restored: Record<string, number>; warnings: string[] };
}

/* ------------------------------- Portfolio -------------------------------- */
export async function fetchPortfolios(workspaceId: string): Promise<Portfolio[]> {
  const { data, error } = await supabase
    .from('portfolios')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .order('name');
  return unwrap<Portfolio[]>(data, error);
}

export async function savePortfolio(input: {
  workspaceId: string; name: string; currency: string; broker?: string | null; id?: string;
}) {
  const { data, error } = await supabase.rpc('save_portfolio', {
    p_workspace: input.workspaceId,
    p_name: input.name,
    p_currency: input.currency,
    p_broker: input.broker ?? null,
    p_id: input.id ?? null
  });
  return unwrap<string>(data, error);
}

export async function fetchPortfolioAssets(workspaceId: string): Promise<PortfolioAsset[]> {
  const { data, error } = await supabase
    .from('portfolio_assets')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('symbol');
  return unwrap<PortfolioAsset[]>(data, error);
}

export async function savePortfolioAsset(input: {
  workspaceId: string; portfolioId: string; symbol: string; name: string;
  exchange?: string | null; currency: string; priceCents?: number; id?: string;
}) {
  const { data, error } = await supabase.rpc('save_portfolio_asset', {
    p_workspace: input.workspaceId,
    p_portfolio: input.portfolioId,
    p_symbol: input.symbol,
    p_name: input.name,
    p_exchange: input.exchange ?? null,
    p_currency: input.currency,
    p_price_cents: input.priceCents ?? 0,
    p_id: input.id ?? null
  });
  return unwrap<string>(data, error);
}

export async function fetchPortfolioPositions(workspaceId: string): Promise<PortfolioPosition[]> {
  const { data, error } = await supabase
    .from('portfolio_positions')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('market_value_cents', { ascending: false });
  return unwrap<PortfolioPosition[]>(data, error);
}

export async function fetchPortfolioTransactions(workspaceId: string, limit = 300): Promise<PortfolioTransaction[]> {
  const { data, error } = await supabase
    .from('portfolio_transactions')
    .select('*, portfolio_assets(symbol, name), portfolios(name)')
    .eq('workspace_id', workspaceId)
    .order('traded_at', { ascending: false })
    .limit(limit);
  return unwrap<PortfolioTransaction[]>(data, error);
}

export async function registerPortfolioTransaction(input: {
  workspaceId: string; portfolioId: string; assetId?: string | null;
  kind: PortfolioTransactionKind; quantity?: number; priceCents?: number; feeCents?: number;
  amountCents?: number; currency: string; accountId?: string | null;
  tradedAt?: string; notes?: string | null; externalId?: string | null;
}) {
  const { data, error } = await supabase.rpc('register_portfolio_transaction', {
    p_workspace: input.workspaceId,
    p_portfolio: input.portfolioId,
    p_asset: input.assetId ?? null,
    p_kind: input.kind,
    p_quantity: input.quantity ?? 0,
    p_price_cents: input.priceCents ?? 0,
    p_fee_cents: input.feeCents ?? 0,
    p_amount_cents: input.amountCents ?? 0,
    p_currency: input.currency,
    p_account: input.accountId ?? null,
    p_traded_at: input.tradedAt ?? new Date().toISOString(),
    p_notes: input.notes ?? null,
    p_external_id: input.externalId ?? null
  });
  return unwrap<string>(data, error);
}

export async function updatePortfolioPrice(assetId: string, priceCents: number, source = 'manual') {
  const { error } = await supabase.rpc('update_portfolio_price', {
    p_asset: assetId, p_price_cents: priceCents, p_source: source, p_at: new Date().toISOString()
  });
  if (error) throw new Error(error.message);
}

export async function voidPortfolioTransaction(id: string, reason: string) {
  const { data, error } = await supabase.rpc('void_portfolio_transaction', { p_txn: id, p_reason: reason });
  return unwrap<{ action: string; message?: string }>(data, error);
}

/* --------------------------------- Payments ------------------------------- */
export async function fetchPayables(workspaceId: string): Promise<Payable[]> {
  const { data, error } = await supabase
    .from('payables')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('due_date', { ascending: true, nullsFirst: false });
  return unwrap<Payable[]>(data, error);
}

export async function createPayable(input: {
  workspaceId: string; beneficiaryType: 'creator' | 'supplier' | 'third_party';
  beneficiaryName: string; description: string; amountCents: number; currency: string;
  dueDate?: string | null; creatorId?: string | null; notes?: string | null;
}) {
  const { data, error } = await supabase.rpc('create_payable', {
    p_workspace: input.workspaceId,
    p_beneficiary_type: input.beneficiaryType,
    p_beneficiary_name: input.beneficiaryName,
    p_description: input.description,
    p_amount_cents: input.amountCents,
    p_currency: input.currency,
    p_due_date: input.dueDate ?? null,
    p_creator_id: input.creatorId ?? null,
    p_notes: input.notes ?? null
  });
  return unwrap<string>(data, error);
}

export async function payPayable(input: {
  payableId: string; accountId: string; amountCents: number; reference?: string | null;
  paidAt?: string; method?: string; notes?: string | null;
}) {
  const { data, error } = await supabase.rpc('pay_payable', {
    p_payable: input.payableId,
    p_account: input.accountId,
    p_amount_cents: input.amountCents,
    p_reference: input.reference ?? null,
    p_paid_at: input.paidAt ?? new Date().toISOString(),
    p_method: input.method ?? 'bank',
    p_notes: input.notes ?? null
  });
  return unwrap<string>(data, error);
}

export async function fetchPayments(workspaceId: string, limit = 300): Promise<Payment[]> {
  const { data, error } = await supabase
    .from('payments')
    .select('*, financial_accounts(name)')
    .eq('workspace_id', workspaceId)
    .order('paid_at', { ascending: false })
    .limit(limit);
  return unwrap<Payment[]>(data, error);
}

export async function fetchPaymentObligations(workspaceId: string): Promise<PaymentObligation[]> {
  const { data, error } = await supabase
    .from('payment_obligations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('due_date', { ascending: true, nullsFirst: false });
  return unwrap<PaymentObligation[]>(data, error);
}

export async function voidPayment(id: string, reason: string) {
  const { data, error } = await supabase.rpc('void_payment', { p_payment: id, p_reason: reason });
  return unwrap<{ action: string; message?: string }>(data, error);
}

/* --------------------------------- Safe delete ---------------------------- */
export async function safeDelete(workspaceId: string, entity: string, id: string, reason: string) {
  const { data, error } = await supabase.rpc('safe_delete', {
    p_workspace: workspaceId, p_entity: entity, p_id: id, p_reason: reason
  });
  return unwrap<{ action: 'deleted' | 'archived' | 'voided' | 'already_voided'; message: string }>(data, error);
}

/* ------------------------------ Hotmart / AI ------------------------------ */
export async function fetchHotmartConnections(workspaceId: string): Promise<HotmartConnection[]> {
  const { data, error } = await supabase.rpc('list_hotmart_connections', { p_workspace: workspaceId });
  return unwrap<HotmartConnection[]>(data, error);
}

export async function saveHotmartConnection(input: {
  workspaceId: string; label: string; clientId: string; clientSecret: string;
  webhookToken: string; id?: string;
}) {
  const { data, error } = await supabase.rpc('save_hotmart_connection', {
    p_workspace: input.workspaceId,
    p_label: input.label,
    p_client_id: input.clientId,
    p_client_secret: input.clientSecret,
    p_webhook_token: input.webhookToken,
    p_id: input.id ?? null
  });
  return unwrap<string>(data, error);
}

export async function deleteHotmartConnection(id: string) {
  const { error } = await supabase.rpc('delete_hotmart_connection', { p_id: id });
  if (error) throw new Error(error.message);
}

export async function fetchAiStatus(workspaceId: string): Promise<AiStatus> {
  const { data, error } = await supabase.rpc('get_ai_status', { p_workspace: workspaceId });
  const rows = unwrap<AiStatus[]>(data, error);
  return rows[0] ?? { configured: false, provider: '', endpoint: '', model: '', updated_at: null };
}

export async function saveAiCredential(input: {
  workspaceId: string; provider: string; endpoint: string; model: string; apiKey: string;
}) {
  const { error } = await supabase.rpc('save_ai_credential', {
    p_workspace: input.workspaceId,
    p_provider: input.provider,
    p_endpoint: input.endpoint,
    p_model: input.model,
    p_api_key: input.apiKey
  });
  if (error) throw new Error(error.message);
}

/* ------------------------------ Team / security --------------------------- */
export async function updateMemberRole(workspaceId: string, userId: string, role: string) {
  const { error } = await supabase.rpc('update_member_role', {
    p_workspace: workspaceId, p_user: userId, p_role: role
  });
  if (error) throw new Error(error.message);
}

export async function removeWorkspaceMember(workspaceId: string, userId: string) {
  const { error } = await supabase.rpc('remove_workspace_member', { p_workspace: workspaceId, p_user: userId });
  if (error) throw new Error(error.message);
}

export async function logSecurityEvent(workspaceId: string, event: string, details: Record<string, unknown> = {}) {
  const { error } = await supabase.rpc('log_security_event', {
    p_workspace: workspaceId, p_event: event, p_details: details
  });
  if (error) throw new Error(error.message);
}

export async function fetchSecurityEvents(workspaceId: string, limit = 60) {
  const { data, error } = await supabase
    .from('security_events')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(limit);
  return unwrap<{ id: number; event: string; severity: string; details: Record<string, unknown>; created_at: string }[]>(data, error);
}

export async function saveProfilePreferences(patch: {
  theme?: string; locale?: string; timezone?: string; notification_prefs?: Record<string, unknown>;
}) {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error('Sesión expirada.');
  const { error } = await supabase.from('profiles').update(patch).eq('id', data.user.id);
  if (error) throw new Error(error.message);
}

/* --------------------------------- FX / search ---------------------------- */
export async function fetchFxStatus(workspaceId: string): Promise<FxRateStatus[]> {
  const { data, error } = await supabase
    .from('fx_rate_status')
    .select('*')
    .eq('workspace_id', workspaceId);
  return unwrap<FxRateStatus[]>(data, error);
}

export async function globalSearch(workspaceId: string, term: string) {
  // PostgREST's `or` filter uses commas and parentheses as syntax, so strip
  // characters that could break or inject the filter expression.
  const safe = term.trim().replace(/[%,()*:"\\]/g, ' ').replace(/\s+/g, ' ').slice(0, 80);
  if (!safe) return { creators: [], products: [], sales: [], documents: [] };
  const needle = `%${safe}%`;
  const [creators, products, sales, documents] = await Promise.all([
    supabase.from('creators').select('id, name, email').eq('workspace_id', workspaceId).ilike('name', needle).limit(5),
    supabase.from('products').select('id, name').eq('workspace_id', workspaceId).ilike('name', needle).limit(5),
    supabase.from('sales').select('id, buyer_name, transaction_code, sale_date').eq('workspace_id', workspaceId)
      .is('deleted_at', null).or(`buyer_name.ilike.${needle},transaction_code.ilike.${needle}`).limit(5),
    supabase.from('documents').select('id, number, counterparty_name').eq('workspace_id', workspaceId)
      .or(`number.ilike.${needle},counterparty_name.ilike.${needle}`).limit(5)
  ]);
  return {
    creators: creators.data ?? [],
    products: products.data ?? [],
    sales: sales.data ?? [],
    documents: documents.data ?? []
  };
}

/* ------------------------------- Assistant -------------------------------- */
export async function askAssistant(input: {
  workspaceId: string; threadId?: string | null; message: string; context?: string;
}) {
  const { data, error } = await supabase.functions.invoke('assistant', {
    body: {
      workspace_id: input.workspaceId,
      thread_id: input.threadId ?? null,
      message: input.message,
      context: input.context ?? ''
    }
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data as {
    thread_id: string;
    reply: string;
    action?: {
      id: string; summary: string; status: string;
      action?: string; params?: Record<string, unknown>;
    } | null;
    data?: Record<string, unknown>;
  };
}

export async function confirmAssistantAction(actionId: string, accountId?: string | null) {
  const { data, error } = await supabase.functions.invoke('assistant', {
    body: { confirm_action_id: actionId, account_id: accountId ?? null }
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data as { ok: boolean; reply: string; result?: Record<string, unknown> };
}

export async function cancelAssistantAction(actionId: string) {
  const { error } = await supabase.from('assistant_actions')
    .update({ status: 'cancelled' })
    .eq('id', actionId)
    .eq('status', 'pending');
  if (error) throw new Error(error.message);
}

export async function fetchAssistantThreads(workspaceId: string) {
  const { data, error } = await supabase
    .from('assistant_threads')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })
    .limit(20);
  return unwrap<import('@/types/models').AssistantThread[]>(data, error);
}

export async function fetchAssistantMessages(threadId: string) {
  const { data, error } = await supabase
    .from('assistant_messages')
    .select('*')
    .eq('thread_id', threadId)
    .order('created_at');
  return unwrap<import('@/types/models').AssistantMessage[]>(data, error);
}
