import { supabase } from './supabase';
import type {
  AccountBalance, AppSettingsRow, AuditEntry, BusinessDocument, Creator, DashboardSummary, Expense,
  ExpenseCategory, FinancialAccount, FxRate, LedgerEntry, Membership, Partnership, PartnershipVersion,
  Product, Sale, SaleStatus, Settlement, SettlementLine, SettlementPreview, SyncRun, Workspace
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
    .order('incurred_at', { ascending: false })
    .limit(limit);
  return unwrap<Expense[]>(data, error);
}

export async function createExpense(input: {
  workspaceId: string; description: string; amountCents: number; currency: string;
  kind: 'expense' | 'income' | 'investment'; accountId?: string | null; partnershipId?: string | null;
  productId?: string | null; categoryId?: string | null; paidBy: 'operator' | 'creator' | 'shared';
  deductible: boolean; incurredAt?: string; receiptPath?: string | null;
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
    p_receipt_path: input.receiptPath ?? null
  });
  return unwrap<string>(data, error);
}

export async function registerMovement(input: {
  workspaceId: string; accountId: string; direction: 'inflow' | 'outflow'; movementType: string;
  amountCents: number; description: string; categoryId?: string | null; occurredAt?: string;
}) {
  const { data, error } = await supabase.rpc('register_movement', {
    p_workspace: input.workspaceId,
    p_account_id: input.accountId,
    p_direction: input.direction,
    p_movement_type: input.movementType,
    p_amount_cents: input.amountCents,
    p_description: input.description,
    p_category_id: input.categoryId ?? null,
    p_occurred_at: input.occurredAt ?? new Date().toISOString()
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
  source: 'trm' | 'bank' | 'manual' | 'hotmart'; effectiveDate: string;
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
  return data as { rate: number; effective_date: string };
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

export async function runHotmartSync(workspaceId: string, from: string, to: string) {
  const { data, error } = await supabase.functions.invoke('hotmart-sync', {
    body: { workspace_id: workspaceId, from, to }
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
