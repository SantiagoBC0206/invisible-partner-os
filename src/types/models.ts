export type WorkspaceRole = 'owner' | 'admin' | 'operator' | 'viewer';
export type CreatorStatus = 'active' | 'paused' | 'ended';
export type PartnershipStatus = 'draft' | 'active' | 'paused' | 'ended';
export type ProductKind = 'course' | 'ebook' | 'mentorship' | 'membership' | 'other';
export type ProductStatus = 'draft' | 'live' | 'paused' | 'retired';
export type SaleStatus = 'pending' | 'approved' | 'partially_refunded' | 'refunded' | 'chargeback' | 'canceled';
export type SaleSource = 'hotmart' | 'manual' | 'other';
export type SettlementStatus = 'draft' | 'approved' | 'paid' | 'void';
export type MovementType =
  | 'sale_income' | 'refund' | 'platform_fee' | 'affiliate_fee' | 'expense' | 'investment'
  | 'capital_contribution' | 'capital_recovery' | 'settlement_payment' | 'transfer_in'
  | 'transfer_out' | 'adjustment' | 'opening';
export type DocumentKind = 'invoice' | 'quote' | 'receipt' | 'settlement_receipt' | 'contract' | 'other';
export type DocumentStatus = 'draft' | 'issued' | 'paid' | 'void';

export interface Workspace {
  id: string;
  name: string;
  legal_name: string | null;
  tax_id: string | null;
  base_currency: string;
  locale: string;
  country?: string | null;
  timezone?: string | null;
  brand_color?: string | null;
  logo_url?: string | null;
  document_prefix?: string | null;
  fiscal_year_start?: number | null;
  notification_prefs?: Record<string, boolean> | null;
  created_by: string;
  created_at: string;
}

export interface Membership {
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  workspaces: Pick<Workspace, 'id' | 'name' | 'base_currency'> | null;
}

export interface Creator {
  id: string;
  workspace_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  country: string | null;
  tax_id: string | null;
  socials: Record<string, string>;
  status: CreatorStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Partnership {
  id: string;
  workspace_id: string;
  creator_id: string;
  name: string;
  status: PartnershipStatus;
  start_date: string;
  end_date: string | null;
  currency: string;
  operator_share_bps: number;
  creator_share_bps: number;
  capital_operator_cents: number;
  capital_creator_cents: number;
  operator_capital_recovered_cents: number;
  creator_capital_recovered_cents: number;
  responsibilities: Record<string, string>;
  notes: string | null;
  created_at: string;
  updated_at: string;
  creators?: Pick<Creator, 'id' | 'name'> | null;
}

export interface PartnershipVersion {
  id: string;
  workspace_id: string;
  partnership_id: string;
  version: number;
  effective_from: string;
  operator_share_bps: number;
  creator_share_bps: number;
  deduct_expenses: boolean;
  recover_capital: boolean;
  distribution_priority: string[];
  terms: Record<string, unknown>;
  notes: string | null;
  is_current: boolean;
  created_at: string;
}

export interface Product {
  id: string;
  workspace_id: string;
  partnership_id: string | null;
  name: string;
  kind: ProductKind;
  status: ProductStatus;
  hotmart_product_id: string | null;
  price_cents: number | null;
  currency: string;
  operator_share_bps_override: number | null;
  launch_date: string | null;
  notes: string | null;
  created_at: string;
  partnerships?: Pick<Partnership, 'id' | 'name'> | null;
}

export interface Sale {
  id: string;
  workspace_id: string;
  product_id: string | null;
  partnership_id: string | null;
  creator_id: string | null;
  source: SaleSource;
  external_id: string | null;
  transaction_code: string | null;
  status: SaleStatus;
  classification_status: 'classified' | 'review';
  hotmart_funding_status: 'pending' | 'settled' | 'withdrawn' | 'banked';
  buyer_name: string | null;
  buyer_email: string | null;
  gross_cents: number;
  currency: string;
  fee_cents: number;
  affiliate_cents: number;
  net_cents: number;
  coupon: string | null;
  installments: number | null;
  sale_date: string;
  approved_at: string | null;
  refunded_at: string | null;
  refund_cents: number;
  review_reason: string | null;
  products?: Pick<Product, 'id' | 'name'> | null;
  partnerships?: Pick<Partnership, 'id' | 'name'> | null;
}

export interface FinancialAccount {
  id: string;
  workspace_id: string;
  name: string;
  kind: 'bank' | 'hotmart' | 'cash' | 'wallet' | 'other';
  currency: string;
  opening_balance_cents: number;
  institution: string | null;
  is_active: boolean;
}

export interface AccountBalance {
  account_id: string;
  workspace_id: string;
  name: string;
  kind: 'bank' | 'hotmart' | 'cash' | 'wallet' | 'other';
  currency: string;
  opening_balance_cents: number;
  movement_cents: number;
  balance_cents: number;
  last_movement_at: string | null;
}

export interface ExpenseCategory {
  id: string;
  workspace_id: string;
  name: string;
  kind: 'expense' | 'income' | 'investment';
  is_deductible: boolean;
  color: string | null;
}

export interface Expense {
  id: string;
  workspace_id: string;
  partnership_id: string | null;
  product_id: string | null;
  category_id: string | null;
  account_id: string | null;
  kind: 'expense' | 'income' | 'investment';
  description: string;
  amount_cents: number;
  currency: string;
  fx_rate: number;
  paid_by: 'operator' | 'creator' | 'shared';
  deductible: boolean;
  incurred_at: string;
  ledger_entry_id: string | null;
  receipt_path: string | null;
  expense_categories?: Pick<ExpenseCategory, 'name' | 'color'> | null;
  partnerships?: Pick<Partnership, 'name'> | null;
}

export interface LedgerEntry {
  id: string;
  workspace_id: string;
  account_id: string;
  direction: 'inflow' | 'outflow';
  movement_type: MovementType;
  amount_cents: number;
  currency: string;
  fx_rate: number;
  base_amount_cents: number;
  base_currency: string;
  category_id: string | null;
  description: string;
  reference_type: string | null;
  reference_id: string | null;
  reverses_entry_id: string | null;
  occurred_at: string;
  created_at: string;
  financial_accounts?: Pick<FinancialAccount, 'name'> | null;
  expense_categories?: Pick<ExpenseCategory, 'name' | 'color'> | null;
}

export interface Settlement {
  id: string;
  workspace_id: string;
  partnership_id: string;
  version_id: string | null;
  period_start: string;
  period_end: string;
  currency: string;
  gross_sales_cents: number;
  refunds_cents: number;
  fees_cents: number;
  net_sales_cents: number;
  deductible_expenses_cents: number;
  capital_recovery_cents: number;
  operator_capital_recovery_cents: number;
  creator_capital_recovery_cents: number;
  distributable_cents: number;
  operator_share_cents: number;
  creator_share_cents: number;
  operator_expenses_paid_cents: number;
  creator_expenses_paid_cents: number;
  operator_total_cents: number;
  creator_total_cents: number;
  status: SettlementStatus;
  calculation: SettlementPreview;
  approved_at: string | null;
  paid_at: string | null;
  paid_account_id: string | null;
  payment_reference: string | null;
  notes: string | null;
  created_at: string;
  partnerships?: Pick<Partnership, 'id' | 'name'> | null;
}

export interface SettlementLine {
  id: string;
  settlement_id: string;
  product_id: string | null;
  product_name: string;
  operator_share_bps: number;
  gross_cents: number;
  refunds_cents: number;
  fees_cents: number;
  net_cents: number;
  distributable_cents: number;
  operator_cents: number;
  creator_cents: number;
}

export interface SettlementLinePreview {
  product_id: string | null;
  product_name: string;
  operator_bps: number;
  gross_cents: number;
  refunds_cents: number;
  fees_cents: number;
  net_cents: number;
  distributable_cents: number;
  operator_cents: number;
  creator_cents: number;
}

export interface SettlementPreview {
  partnership_id: string;
  partnership_name: string;
  creator_name: string;
  currency: string;
  period_start: string;
  period_end: string;
  version_id: string | null;
  version: number | null;
  operator_share_bps: number;
  creator_share_bps: number;
  gross_sales_cents: number;
  refunds_cents: number;
  fees_cents: number;
  net_sales_cents: number;
  deductible_expenses_cents: number;
  capital_recovery_cents: number;
  operator_capital_recovery_cents: number;
  creator_capital_recovery_cents: number;
  distributable_cents: number;
  operator_share_cents: number;
  creator_share_cents: number;
  operator_expenses_paid_cents: number;
  creator_expenses_paid_cents: number;
  operator_total_cents: number;
  creator_total_cents: number;
  sales_count: number;
  lines: SettlementLinePreview[];
  warnings: string[];
}

export interface FxRate {
  id: string;
  workspace_id: string;
  base_currency: string;
  quote_currency: string;
  rate: number;
  source: 'trm' | 'bank' | 'manual' | 'hotmart' | 'market';
  effective_date: string;
  created_at: string;
}

export interface FxRateStatus {
  workspace_id: string;
  base_currency: string;
  quote_currency: string;
  rate: number;
  source: FxRate['source'];
  effective_date: string;
  created_at: string;
  age_days: number;
}

export interface DocumentItem {
  description: string;
  quantity: number;
  unit_cents: number;
  total_cents: number;
}

export interface BusinessDocument {
  id: string;
  workspace_id: string;
  kind: DocumentKind;
  number: string | null;
  entity_type: string | null;
  entity_id: string | null;
  counterparty_name: string | null;
  counterparty_tax_id: string | null;
  issue_date: string;
  due_date: string | null;
  status: DocumentStatus;
  currency: string;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  notes: string | null;
  line_items: DocumentItem[];
  created_at: string;
}

export interface AuditEntry {
  id: number;
  workspace_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  created_at: string;
}

export interface DashboardSummary {
  period: { from: string; to: string };
  base_currency: string;
  kpis: {
    gross_cents: number;
    refunds_cents: number;
    fees_cents: number;
    net_revenue_cents: number;
    other_income_cents: number;
    expenses_cents: number;
    investments_cents: number;
    ad_spend_cents: number;
    profit_cents: number;
    margin_bps: number;
    roi_bps: number;
    roas_bps: number;
    sales_count: number;
    avg_ticket_cents: number;
    refund_rate_bps: number;
    cash_available_cents: number;
    pending_settlements_cents: number;
  };
  monthly: { month: string; gross_cents: number; net_cents: number; expenses_cents: number; profit_cents: number }[];
  top_products: { id: string; name: string; net_cents: number; sales_count: number }[];
  partnerships: {
    id: string; name: string; creator_name: string; currency: string;
    net_cents: number; sales_count: number; operator_share_bps: number; creator_share_bps: number;
  }[];
  cash_by_currency: { currency: string; balance_cents: number; rate: number }[];
  alerts: { level: 'info' | 'warning' | 'error'; title: string; detail: string; link: string }[];
}

export interface AppSettingsRow {
  workspace_id: string;
  key: string;
  value: Record<string, unknown>;
  updated_at: string;
}

export interface SyncRun {
  id: string;
  workspace_id: string;
  source: string;
  status: 'running' | 'success' | 'partial' | 'failed';
  started_at: string;
  finished_at: string | null;
  items_seen: number;
  items_imported: number;
  items_skipped: number;
  items_failed: number;
  error: string | null;
}

/* ------------------------------- Portfolio -------------------------------- */
export interface Portfolio {
  id: string;
  workspace_id: string;
  name: string;
  currency: string;
  broker: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
}

export interface PortfolioAsset {
  id: string;
  workspace_id: string;
  portfolio_id: string;
  symbol: string;
  name: string;
  exchange: string | null;
  currency: string;
  current_price_cents: number;
  price_updated_at: string | null;
  price_source: string;
  created_at: string;
}

export type PortfolioTransactionKind = 'buy' | 'sell' | 'dividend' | 'fee' | 'contribution' | 'withdrawal';

export interface PortfolioTransaction {
  id: string;
  workspace_id: string;
  portfolio_id: string;
  asset_id: string | null;
  kind: PortfolioTransactionKind;
  quantity: number;
  price_cents: number;
  fee_cents: number;
  amount_cents: number;
  currency: string;
  account_id: string | null;
  ledger_entry_id: string | null;
  traded_at: string;
  notes: string | null;
  external_id: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
  portfolio_assets?: Pick<PortfolioAsset, 'symbol' | 'name'> | null;
  portfolios?: Pick<Portfolio, 'name'> | null;
}

export interface PortfolioPosition {
  asset_id: string;
  workspace_id: string;
  portfolio_id: string;
  portfolio_name: string;
  portfolio_currency: string;
  symbol: string;
  name: string;
  exchange: string | null;
  currency: string;
  current_price_cents: number;
  price_updated_at: string | null;
  price_source: string;
  quantity: number;
  average_cost_cents: number;
  invested_cents: number;
  market_value_cents: number;
  unrealized_cents: number;
  realized_cents: number;
}

/* --------------------------------- Payments ------------------------------- */
export interface Payable {
  id: string;
  workspace_id: string;
  beneficiary_type: 'creator' | 'supplier' | 'third_party';
  beneficiary_name: string;
  creator_id: string | null;
  description: string;
  amount_cents: number;
  currency: string;
  due_date: string | null;
  status: 'pending' | 'partial' | 'paid' | 'void';
  paid_cents: number;
  notes: string | null;
  created_at: string;
}

export interface Payment {
  id: string;
  workspace_id: string;
  payable_id: string | null;
  settlement_id: string | null;
  source: 'payable' | 'settlement' | 'manual';
  beneficiary_type: 'creator' | 'supplier' | 'third_party';
  beneficiary_name: string;
  amount_cents: number;
  currency: string;
  account_id: string | null;
  paid_at: string;
  method: string;
  reference: string | null;
  notes: string | null;
  status: 'posted' | 'void';
  ledger_entry_id: string | null;
  created_at: string;
  financial_accounts?: Pick<FinancialAccount, 'name'> | null;
}

export interface PaymentObligation {
  obligation_id: string;
  workspace_id: string;
  source: 'payable' | 'settlement';
  beneficiary_type: 'creator' | 'supplier' | 'third_party';
  beneficiary_name: string;
  description: string;
  pending_cents: number;
  amount_cents: number;
  paid_cents: number;
  currency: string;
  due_date: string | null;
  status: string;
  settlement_id: string | null;
}

/* ------------------------------ Hotmart / AI ------------------------------ */
export interface HotmartConnection {
  id: string;
  label: string;
  client_id_masked: string;
  status: 'connected' | 'error' | 'disabled';
  last_sync_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface AssistantThread {
  id: string;
  workspace_id: string;
  user_id: string;
  title: string;
  context: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssistantMessage {
  id: string;
  thread_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  data: Record<string, unknown>;
  created_at: string;
}

export interface AssistantAction {
  id: string;
  action: string;
  params: Record<string, unknown>;
  summary: string;
  status: 'pending' | 'executed' | 'cancelled' | 'failed';
  result: Record<string, unknown> | null;
  created_at: string;
  executed_at: string | null;
}

export interface AiStatus {
  configured: boolean;
  provider: string;
  endpoint: string;
  model: string;
  updated_at: string | null;
}
