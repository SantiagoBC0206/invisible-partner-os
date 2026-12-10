import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight, Banknote, Landmark, Paperclip, Plus, RotateCcw, Search, Trash2, Wallet
} from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal,
  PageHeader, Select, Stat, Table, Tabs, Td, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  createExpense, createTransfer, fetchAccounts, fetchCategories, fetchExpenses, fetchLedger,
  fetchPartnerships, fetchProducts, receiptUrl, registerMovement, reverseEntry, safeDelete,
  saveAccount, uploadReceipt
} from '@/lib/api';
import { enqueueExpense, enqueueMovement } from '@/lib/offline';
import { formatDateTime, formatMoney, parseAmountToCents, todayISO } from '@/lib/format';
import type { AccountBalance, Expense, LedgerEntry, MovementType, Partnership, Product } from '@/types/models';

type TabValue = 'movements' | 'expenses' | 'accounts';

const MOVEMENT_LABEL: Record<MovementType, string> = {
  sale_income: 'Ingreso por venta',
  refund: 'Reembolso',
  platform_fee: 'Comisión plataforma',
  affiliate_fee: 'Comisión afiliado',
  expense: 'Gasto',
  investment: 'Inversión',
  capital_contribution: 'Aporte de capital',
  capital_recovery: 'Recuperación de capital',
  settlement_payment: 'Pago a creador',
  transfer_in: 'Transferencia recibida',
  transfer_out: 'Transferencia enviada',
  adjustment: 'Ajuste',
  opening: 'Saldo inicial'
};

export function FinancePage() {
  const { workspaceId, canWrite, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabValue>('movements');
  const [search, setSearch] = useState('');
  const [movementModal, setMovementModal] = useState(false);
  const [accountModal, setAccountModal] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<LedgerEntry | null>(null);
  const [expenseTarget, setExpenseTarget] = useState<Expense | null>(null);
  const [accountTarget, setAccountTarget] = useState<AccountBalance | null>(null);
  const [deleteReason, setDeleteReason] = useState('Registro creado por error');
  const [deleting, setDeleting] = useState(false);

  const accounts = useQuery({ queryKey: ['accounts', workspaceId], queryFn: () => fetchAccounts(workspaceId) });
  const ledger = useQuery({ queryKey: ['ledger', workspaceId], queryFn: () => fetchLedger(workspaceId) });
  const expenses = useQuery({ queryKey: ['expenses', workspaceId], queryFn: () => fetchExpenses(workspaceId) });
  const categories = useQuery({ queryKey: ['categories', workspaceId], queryFn: () => fetchCategories(workspaceId) });
  const partnerships = useQuery({ queryKey: ['partnerships', workspaceId], queryFn: () => fetchPartnerships(workspaceId) });
  const products = useQuery({ queryKey: ['products', workspaceId], queryFn: () => fetchProducts(workspaceId) });

  const toast = useToast();
  const reverseMutation = useMutation({
    mutationFn: (entry: LedgerEntry) => reverseEntry(entry.id, `Reverso manual: ${entry.description}`),
    onSuccess: () => {
      toast.success('Reverso registrado');
      void queryClient.invalidateQueries({ queryKey: ['ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setReverseTarget(null);
    }
  });

  const filteredLedger = useMemo(() => {
    const list = ledger.data ?? [];
    if (!search.trim()) return list;
    const needle = search.toLowerCase();
    return list.filter((entry) => `${entry.description} ${entry.financial_accounts?.name ?? ''}`.toLowerCase().includes(needle));
  }, [ledger.data, search]);

  if (ledger.isLoading || accounts.isLoading) return <LoadingBlock label="Cargando finanzas…" />;
  if (ledger.error || accounts.error) {
    return <ErrorBlock message={((ledger.error ?? accounts.error) as Error).message} onRetry={() => { void ledger.refetch(); void accounts.refetch(); }} />;
  }

  const accts = accounts.data ?? [];

  return (
    <div>
      <PageHeader
        title="Centro financiero"
        description="Ingresos, gastos, inversiones y cuentas. El libro es inmutable: se corrige con reversos."
        actions={canWrite && (
          <>
            <Button variant="outline" size="sm" icon={<Landmark className="h-3.5 w-3.5" />} onClick={() => setAccountModal(true)}>Nueva cuenta</Button>
            <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setMovementModal(true)}>Nuevo movimiento</Button>
          </>
        )}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {accts.slice(0, 4).map((account) => (
          <Stat
            key={account.account_id}
            label={account.name}
            value={formatMoney(account.balance_cents, account.currency)}
            hint={`${account.kind === 'hotmart' ? 'Saldo Hotmart' : account.kind === 'bank' ? 'Cuenta bancaria' : account.kind === 'cash' ? 'Efectivo' : 'Cuenta'} · ${account.currency}`}
            icon={<Wallet className="h-4 w-4" />}
            tone={account.balance_cents >= 0 ? 'info' : 'danger'}
          />
        ))}
        {accts.length === 0 && (
          <Card className="sm:col-span-2 xl:col-span-4"><EmptyState title="Sin cuentas" description="Crea una cuenta bancaria o de efectivo para empezar." /></Card>
        )}
      </div>

      <Card className="mt-3" bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
          <Tabs
            value={tab}
            onChange={(value) => setTab(value)}
            tabs={[
              { value: 'movements', label: 'Libro de movimientos', count: filteredLedger.length },
              { value: 'expenses', label: 'Gastos e inversiones', count: expenses.data?.length },
              { value: 'accounts', label: 'Cuentas', count: accts.length }
            ]}
          />
          {tab === 'movements' && (
            <div className="relative ml-auto">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar movimiento" className="h-8 w-56 pl-8 text-xs" />
            </div>
          )}
        </div>

        {tab === 'movements' && (
          filteredLedger.length === 0 ? (
            <EmptyState icon={<Banknote className="h-5 w-5" />} title="Sin movimientos" description="Registra un ingreso, gasto o inversión para comenzar." />
          ) : (
            <Table>
              <thead className="bg-ink-50/70">
                <tr>
                  <Th>Fecha</Th><Th>Descripción</Th><Th>Cuenta</Th><Th>Tipo</Th>
                  <Th className="text-right">Monto</Th><Th className="text-right">Base</Th><Th />
                </tr>
              </thead>
              <tbody>
                {filteredLedger.map((entry) => (
                  <tr key={entry.id} className="table-row">
                    <Td className="whitespace-nowrap text-xs text-ink-500">{formatDateTime(entry.occurred_at)}</Td>
                    <Td>
                      <p className="font-medium text-ink-800">{entry.description}</p>
                      {entry.reverses_entry_id && <Badge tone="warning">reverso</Badge>}
                    </Td>
                    <Td className="text-xs">{entry.financial_accounts?.name ?? '--'}</Td>
                    <Td className="text-xs">{MOVEMENT_LABEL[entry.movement_type] ?? entry.movement_type}</Td>
                    <Td className={`text-right font-medium tabular-nums ${entry.direction === 'inflow' ? 'text-emerald-700' : 'text-red-600'}`}>
                      {entry.direction === 'inflow' ? '+' : '−'}{formatMoney(entry.amount_cents, entry.currency)}
                    </Td>
                    <Td className="text-right text-xs tabular-nums text-ink-500">{formatMoney(entry.base_amount_cents, entry.base_currency)}</Td>
                    <Td className="text-right">
                      {canWrite && !entry.reverses_entry_id && (
                        <button
                          onClick={() => setReverseTarget(entry)}
                          className="rounded p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
                          title="Reversar movimiento"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )
        )}

        {tab === 'expenses' && (
          (expenses.data ?? []).length === 0 ? (
            <EmptyState title="Sin gastos" description="Los gastos deducibles reducen la base de la liquidación." />
          ) : (
            <Table>
              <thead className="bg-ink-50/70">
                <tr><Th>Fecha</Th><Th>Descripción</Th><Th>Categoría</Th><Th>Asociación</Th><Th>Tipo</Th><Th className="text-right">Monto</Th><Th>Pagó</Th></tr>
              </thead>
              <tbody>
                {(expenses.data ?? []).map((expense) => <ExpenseRow key={expense.id} expense={expense} canDelete={isAdmin} onDelete={() => setExpenseTarget(expense)} />)}
              </tbody>
            </Table>
          )
        )}

        {tab === 'accounts' && (
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {accts.map((account) => <AccountCard key={account.account_id} account={account} canDelete={isAdmin} onDelete={() => setAccountTarget(account)} />)}
          </div>
        )}
      </Card>

      <p className="mt-3 text-xs text-ink-400">
        Los movimientos aprobados no se editan ni se borran. Un error se corrige con un reverso, que conserva el rastro completo.
      </p>

      {movementModal && categories.data && (
        <MovementModal
          workspaceId={workspaceId}
          accounts={accts}
          categories={categories.data}
          partnerships={partnerships.data ?? []}
          products={products.data ?? []}
          onClose={() => setMovementModal(false)}
          onSaved={() => {
            setMovementModal(false);
            void queryClient.invalidateQueries({ queryKey: ['ledger'] });
            void queryClient.invalidateQueries({ queryKey: ['expenses'] });
            void queryClient.invalidateQueries({ queryKey: ['accounts'] });
            void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          }}
        />
      )}
      {accountModal && (
        <AccountModal
          workspaceId={workspaceId}
          onClose={() => setAccountModal(false)}
          onSaved={() => { setAccountModal(false); void queryClient.invalidateQueries({ queryKey: ['accounts'] }); }}
        />
      )}
      <ConfirmDialog
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Reversar movimiento"
        message={`Se creará el movimiento inverso de "${reverseTarget?.description ?? ''}" por ${formatMoney(reverseTarget?.amount_cents, reverseTarget?.currency)}. El registro original se conserva.`}
        confirmLabel="Crear reverso"
        loading={reverseMutation.isPending}
        onConfirm={() => reverseTarget && reverseMutation.mutate(reverseTarget)}
      />
      <ConfirmDialog
        open={Boolean(expenseTarget)}
        onClose={() => setExpenseTarget(null)}
        title="Eliminar o reversar gasto"
        message={(
          <div className="mt-2 space-y-2">
            <p>Si el gasto ya afectó saldos, se reversará y se conservará el registro. Si no, se eliminará.</p>
            <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Motivo" />
          </div>
        )}
        confirmLabel="Eliminar / reversar"
        loading={deleting}
        onConfirm={async () => {
          if (!expenseTarget) return;
          setDeleting(true);
          try {
            const result = await safeDelete(workspaceId, 'expense', expenseTarget.id, deleteReason);
            toast.success(result.message);
            setExpenseTarget(null);
            void queryClient.invalidateQueries({ queryKey: ['expenses'] });
            void queryClient.invalidateQueries({ queryKey: ['ledger'] });
            void queryClient.invalidateQueries({ queryKey: ['accounts'] });
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo eliminar');
          } finally { setDeleting(false); }
        }}
      />
      <ConfirmDialog
        open={Boolean(accountTarget)}
        onClose={() => setAccountTarget(null)}
        title="Eliminar o desactivar cuenta"
        message={(
          <div className="mt-2 space-y-2">
            <p>{accountTarget?.name}. Si tiene movimientos, se desactivará para conservar el histórico. Si no, se eliminará.</p>
            <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Motivo" />
          </div>
        )}
        confirmLabel="Eliminar / desactivar"
        loading={deleting}
        onConfirm={async () => {
          if (!accountTarget) return;
          setDeleting(true);
          try {
            const result = await safeDelete(workspaceId, 'financial_account', accountTarget.account_id, deleteReason);
            toast.success(result.message);
            setAccountTarget(null);
            void queryClient.invalidateQueries({ queryKey: ['accounts'] });
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo eliminar');
          } finally { setDeleting(false); }
        }}
      />
    </div>
  );
}

function ExpenseRow({ expense, canDelete, onDelete }: { expense: Expense; canDelete: boolean; onDelete: () => void }) {
  const toast = useToast();
  const labels: Record<string, string> = { expense: 'Gasto', investment: 'Inversión', income: 'Ingreso' };
  const openReceipt = async () => {
    if (!expense.receipt_path) return;
    try {
      const url = await receiptUrl(expense.receipt_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo abrir el comprobante.');
    }
  };
  return (
    <tr className="table-row">
      <Td className="whitespace-nowrap text-xs text-ink-500">{formatDateTime(expense.incurred_at)}</Td>
      <Td className="font-medium text-ink-800">{expense.description}</Td>
      <Td className="text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: expense.expense_categories?.color ?? '#cbd5e1' }} />
          {expense.expense_categories?.name ?? 'Sin categoría'}
        </span>
      </Td>
      <Td className="text-xs">{expense.partnerships?.name ?? 'General'}</Td>
      <Td className="text-xs">{labels[expense.kind]}</Td>
      <Td className="text-right font-medium tabular-nums">{formatMoney(expense.amount_cents, expense.currency)}</Td>
      <Td className="text-xs capitalize">
        <span className="flex items-center justify-between gap-2">
          {expense.paid_by === 'operator' ? 'Operador' : expense.paid_by === 'creator' ? 'Creador' : 'Compartido'}
          <span className="flex items-center gap-0.5">
            {expense.receipt_path && (
              <button onClick={openReceipt} className="rounded p-1 text-ink-300 hover:bg-ink-100 hover:text-ink-700" title="Ver comprobante">
                <Paperclip className="h-3.5 w-3.5" />
              </button>
            )}
            {canDelete && <button onClick={onDelete} className="rounded p-1 text-ink-300 hover:bg-red-50 hover:text-red-600" title="Eliminar gasto"><Trash2 className="h-3.5 w-3.5" /></button>}
          </span>
        </span>
      </Td>
    </tr>
  );
}

function AccountCard({ account, canDelete, onDelete }: { account: AccountBalance; canDelete: boolean; onDelete: () => void }) {
  return (
    <div className="rounded-xl border border-ink-200 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-ink-800">{account.name}</p>
        <span className="flex items-center gap-1">
          <Badge tone="neutral">{account.currency}</Badge>
          {canDelete && <button onClick={onDelete} className="rounded p-1 text-ink-300 hover:bg-red-50 hover:text-red-600" title="Eliminar cuenta"><Trash2 className="h-3.5 w-3.5" /></button>}
        </span>
      </div>
      <p className="mt-3 text-xl font-semibold tabular-nums text-ink-950">{formatMoney(account.balance_cents, account.currency)}</p>
      <p className="mt-1 text-[11px] text-ink-400">
        Saldo inicial {formatMoney(account.opening_balance_cents, account.currency)}
        {account.last_movement_at ? ` · último mov. ${formatDateTime(account.last_movement_at)}` : ''}
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
function MovementModal({
  workspaceId, accounts, categories, partnerships, products, onClose, onSaved
}: {
  workspaceId: string; accounts: AccountBalance[]; categories: { id: string; name: string; kind: string }[];
  partnerships: Partnership[]; products: Product[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<'expense' | 'investment' | 'income' | 'transfer' | 'contribution'>('expense');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(accounts[0]?.currency ?? 'COP');
  const [accountId, setAccountId] = useState(accounts[0]?.account_id ?? '');
  const [toAccount, setToAccount] = useState(accounts[1]?.account_id ?? '');
  const [rate, setRate] = useState('1');
  const [categoryId, setCategoryId] = useState('');
  const [partnershipId, setPartnershipId] = useState('');
  const [productId, setProductId] = useState('');
  const [paidBy, setPaidBy] = useState<'operator' | 'creator' | 'shared'>('operator');
  const [deductible, setDeductible] = useState(true);
  const [date, setDate] = useState(todayISO());
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const relevantCategories = categories.filter((category) =>
    mode === 'expense' ? category.kind === 'expense'
      : mode === 'investment' ? category.kind === 'investment'
        : category.kind === 'income'
  );

  const save = async () => {
    const cents = parseAmountToCents(amount);
    if (!description.trim()) return toast.error('Escribe una descripción.');
    if (cents <= 0) return toast.error('El monto debe ser mayor que cero.');

    setSaving(true);
    try {
      const occurredAt = new Date(`${date}T12:00:00`).toISOString();

      if (mode === 'transfer') {
        if (!accountId || !toAccount || accountId === toAccount) throw new Error('Selecciona cuentas distintas.');
        await createTransfer({
          workspaceId, fromAccount: accountId, toAccount, amountCents: cents,
          rate: Number(rate) || 1, description, occurredAt
        });
      } else if (mode === 'income' || mode === 'contribution') {
        if (!accountId) throw new Error('Selecciona una cuenta.');
        const movementPayload = {
          workspaceId, accountId, direction: 'inflow' as const,
          movementType: mode === 'contribution' ? 'capital_contribution' : 'adjustment',
          amountCents: cents, description, categoryId: categoryId || null, occurredAt
        };
        if (!navigator.onLine) {
          await enqueueMovement(movementPayload);
          toast.info('Sin conexión: el ingreso quedó en la cola de este dispositivo.');
          onSaved();
          return;
        }
        await registerMovement(movementPayload);
      } else {
        let receiptPath: string | null = null;
        if (receiptFile) {
          if (!navigator.onLine) throw new Error('Conecta a internet para adjuntar el comprobante o regístralo sin archivo.');
          receiptPath = await uploadReceipt(workspaceId, receiptFile);
        }
        const payload = {
          workspaceId, description, amountCents: cents, currency,
          kind: mode as 'expense' | 'investment',
          accountId: accountId || null,
          partnershipId: partnershipId || null,
          productId: productId || null,
          categoryId: categoryId || null,
          paidBy, deductible, incurredAt: occurredAt, receiptPath
        };
        if (!navigator.onLine) {
          await enqueueExpense(payload);
          toast.info('Sin conexión: el gasto quedó guardado en este dispositivo y se sincronizará.');
          onSaved();
          return;
        }
        await createExpense(payload);
      }
      toast.success('Movimiento registrado');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo registrar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Nuevo movimiento" size="lg"
      description="Los movimientos se publican en el libro financiero de forma inmediata."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Registrar</Button></>}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1">
          {([
            ['expense', 'Gasto'], ['investment', 'Inversión'], ['income', 'Ingreso'],
            ['transfer', 'Transferencia'], ['contribution', 'Aporte de capital']
          ] as const).map(([value, label]) => (
            <button
              key={value}
              onClick={() => { setMode(value); setCategoryId(''); }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${mode === value ? 'bg-ink-950 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Descripción" required className="sm:col-span-2">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={mode === 'expense' ? 'Campaña Meta Ads enero' : 'Detalle del movimiento'} />
          </Field>
          <Field label="Monto" required>
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" inputMode="decimal" />
          </Field>
          <Field label={mode === 'transfer' ? 'Moneda origen' : 'Moneda'}>
            <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {Array.from(new Set([...accounts.map((a) => a.currency), 'COP', 'USD', 'EUR', 'MXN'])).map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>

          <Field label={mode === 'transfer' ? 'Cuenta origen' : 'Cuenta'}>
            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Sin cuenta (devengo)</option>
              {accounts.map((account) => <option key={account.account_id} value={account.account_id}>{account.name} · {account.currency}</option>)}
            </Select>
          </Field>

          {mode === 'transfer' ? (
            <>
              <Field label="Cuenta destino">
                <Select value={toAccount} onChange={(e) => setToAccount(e.target.value)}>
                  {accounts.map((account) => <option key={account.account_id} value={account.account_id}>{account.name} · {account.currency}</option>)}
                </Select>
              </Field>
              <Field label="Tasa de cambio" hint="Unidades de la cuenta destino por 1 de la cuenta origen.">
                <Input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" />
              </Field>
            </>
          ) : (
            <Field label="Fecha">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          )}

          {mode !== 'transfer' && (
            <Field label="Categoría">
              <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Sin categoría</option>
                {relevantCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </Select>
            </Field>
          )}

          {(mode === 'expense' || mode === 'investment') && (
            <>
              <Field label="Asociación">
                <Select value={partnershipId} onChange={(e) => setPartnershipId(e.target.value)}>
                  <option value="">General (sin asociación)</option>
                  {partnerships.map((partnership) => <option key={partnership.id} value={partnership.id}>{partnership.name}</option>)}
                </Select>
              </Field>
              <Field label="Producto">
                <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
                  <option value="">Ninguno</option>
                  {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                </Select>
              </Field>
              <Field label="¿Quién lo pagó?">
                <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value as typeof paidBy)}>
                  <option value="operator">Operador</option>
                  <option value="creator">Creador</option>
                  <option value="shared">Compartido 50/50</option>
                </Select>
              </Field>
              <label className="flex items-center gap-2 self-end pb-2 text-xs text-ink-600">
                <input type="checkbox" checked={deductible} onChange={(e) => setDeductible(e.target.checked)} className="h-4 w-4 rounded border-ink-300" />
                Deducible en la liquidación
              </label>
              <Field label="Comprobante" className="sm:col-span-2" hint="Imagen o PDF privado. Se adjunta al gasto y se puede abrir después.">
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-ink-300 bg-ink-50 px-3 py-2 text-xs text-ink-500 hover:border-brand-400 hover:text-brand-700">
                  <span className="inline-flex items-center gap-2">
                    <Paperclip className="h-3.5 w-3.5" />
                    {receiptFile ? receiptFile.name : 'Seleccionar archivo'}
                  </span>
                  <span className="text-[10px] text-ink-400">JPG, PNG o PDF · máx. 10 MB</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    disabled={!navigator.onLine}
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      if (file && file.size > 10 * 1024 * 1024) {
                        toast.error('El comprobante supera 10 MB.');
                        event.target.value = '';
                        return;
                      }
                      setReceiptFile(file);
                    }}
                  />
                </label>
              </Field>
            </>
          )}
        </div>

        {mode === 'expense' && !navigator.onLine && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Estás sin conexión. El gasto se guardará en este dispositivo y se enviará al recuperar la red.
          </p>
        )}
        {mode !== 'transfer' && mode !== 'expense' && mode !== 'investment' && (
          <p className="text-xs text-ink-400">
            Los ingresos y aportes se registran como ajuste o aporte de capital; no crean una venta.
          </p>
        )}
      </div>
    </Modal>
  );
}

function AccountModal({
  workspaceId, onClose, onSaved
}: { workspaceId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'bank' | 'hotmart' | 'cash' | 'wallet' | 'other'>('bank');
  const [currency, setCurrency] = useState('COP');
  const [opening, setOpening] = useState('');
  const [institution, setInstitution] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) return toast.error('Escribe un nombre.');
    setSaving(true);
    try {
      await saveAccount(workspaceId, {
        name: name.trim(), kind, currency,
        opening_balance_cents: parseAmountToCents(opening) || 0,
        institution: institution || null
      });
      toast.success('Cuenta creada');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear la cuenta');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Nueva cuenta"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Crear cuenta</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre" required className="sm:col-span-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Bancolombia pesos" />
        </Field>
        <Field label="Tipo">
          <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="bank">Banco</option>
            <option value="hotmart">Saldo Hotmart</option>
            <option value="cash">Efectivo</option>
            <option value="wallet">Billetera digital</option>
            <option value="other">Otra</option>
          </Select>
        </Field>
        <Field label="Moneda">
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {['COP', 'USD', 'EUR', 'MXN'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Saldo inicial">
          <Input value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0,00" inputMode="decimal" />
        </Field>
        <Field label="Institución">
          <Input value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="Opcional" />
        </Field>
      </div>
      <div className="mt-3 flex gap-2 rounded-lg bg-ink-50 p-3">
        <ArrowLeftRight className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
        <p className="text-xs text-ink-500">El saldo inicial no es un movimiento: es el punto de partida de la cuenta.</p>
      </div>
    </Modal>
  );
}
