import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, CalendarClock, CheckCircle2, FileText, HandCoins, Plus, Receipt, Undo2
} from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal,
  PageHeader, Select, Stat, Table, Tabs, Td, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  createPayable, fetchAccounts, fetchCreators, fetchPayables, fetchPaymentObligations,
  fetchDocuments, fetchFxStatus, fetchPayments, fetchWorkspace, payPayable, paySettlement, voidPayment
} from '@/lib/api';
import { makeRateLookup } from '@/lib/fx';
import { formatDate, formatDateTime, formatMoney, parseAmountToCents, todayISO } from '@/lib/format';
import type {
  AccountBalance, Creator, Payment, PaymentObligation
} from '@/types/models';
import { cn } from '@/lib/utils';

type Tab = 'obligations' | 'history';

export function PaymentsPage() {
  const { workspaceId, canWrite } = useWorkspace();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('obligations');
  const [payableModal, setPayableModal] = useState(false);
  const [payTarget, setPayTarget] = useState<PaymentObligation | null>(null);
  const [voidTarget, setVoidTarget] = useState<Payment | null>(null);
  const [voidReason, setVoidReason] = useState('Pago registrado por error');
  const [voiding, setVoiding] = useState(false);

  const obligations = useQuery({ queryKey: ['payment-obligations', workspaceId], queryFn: () => fetchPaymentObligations(workspaceId) });
  const payments = useQuery({ queryKey: ['payments', workspaceId], queryFn: () => fetchPayments(workspaceId) });
  const payables = useQuery({ queryKey: ['payables', workspaceId], queryFn: () => fetchPayables(workspaceId) });
  const accounts = useQuery({ queryKey: ['accounts', workspaceId], queryFn: () => fetchAccounts(workspaceId) });
  const creators = useQuery({ queryKey: ['creators', workspaceId], queryFn: () => fetchCreators(workspaceId) });
  const workspace = useQuery({ queryKey: ['workspace', workspaceId], queryFn: () => fetchWorkspace(workspaceId) });
  const fxStatus = useQuery({ queryKey: ['fx-status', workspaceId], queryFn: () => fetchFxStatus(workspaceId) });
  const documents = useQuery({ queryKey: ['documents', workspaceId], queryFn: () => fetchDocuments(workspaceId) });

  const invalidate = () => {
    ['payment-obligations', 'payments', 'payables', 'accounts', 'dashboard', 'settlements']
      .forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
  };

  const baseCurrency = workspace.data?.base_currency ?? obligations.data?.[0]?.currency ?? 'COP';
  const pendingTotal = useMemo(() => {
    const lookup = makeRateLookup(fxStatus.data ?? []);
    return (obligations.data ?? []).reduce((sum, item) => {
      const rate = lookup(item.currency, baseCurrency);
      return sum + (rate ? Math.round(item.pending_cents * rate) : 0);
    }, 0);
  }, [obligations.data, fxStatus.data, baseCurrency]);
  const overdue = useMemo(
    () => (obligations.data ?? []).filter((item) => item.due_date && new Date(`${item.due_date}T23:59:59`) < new Date()),
    [obligations.data]
  );
  const paymentDocuments = useMemo(() => {
    const map = new Map<string, string>();
    for (const document of documents.data ?? []) {
      if (document.entity_type === 'payment' && document.entity_id && document.status !== 'void') {
        map.set(document.entity_id, document.id);
      }
    }
    return map;
  }, [documents.data]);

  if (obligations.isLoading || payments.isLoading) return <LoadingBlock label="Cargando pagos y obligaciones…" />;
  if (obligations.error || payments.error) {
    return <ErrorBlock message={((obligations.error ?? payments.error) as Error).message} onRetry={() => { void obligations.refetch(); void payments.refetch(); }} />;
  }

  return (
    <div>
      <PageHeader
        title="Pagos y obligaciones"
        description="Pagos a creadores, proveedores y terceros. Los movimientos históricos de liquidaciones se conservan, pero ya no tienen una sección independiente."
        actions={canWrite && (
          <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setPayableModal(true)}>
            Nueva obligación
          </Button>
        )}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Pendiente de pago" value={formatMoney(pendingTotal, baseCurrency)} hint={`${obligations.data?.length ?? 0} obligaciones abiertas`} icon={<HandCoins className="h-4 w-4" />} tone="warning" />
        <Stat label="Obligaciones vencidas" value={String(overdue.length)} hint="Revisa fechas de vencimiento" icon={<CalendarClock className="h-4 w-4" />} tone={overdue.length ? 'danger' : 'success'} />
        <Stat label="Pagos registrados" value={String((payments.data ?? []).filter((item) => item.status === 'posted').length)} hint="Incluye pagos de obligaciones y liquidaciones" icon={<CheckCircle2 className="h-4 w-4" />} tone="brand" />
      </div>

      <Card className="mt-4" bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'obligations', label: 'Por pagar', count: obligations.data?.length },
              { value: 'history', label: 'Historial de pagos', count: payments.data?.length }
            ]}
          />
          <p className="ml-auto text-[11px] text-ink-400">Los pagos se contabilizan contra una cuenta financiera.</p>
        </div>

        {tab === 'obligations' && (
          (obligations.data ?? []).length === 0 ? (
            <EmptyState
              icon={<HandCoins className="h-5 w-5" />}
              title="No hay obligaciones pendientes"
              description="Crea una obligación para un proveedor, un pago parcial o una deuda pendiente."
              action={canWrite && <Button size="sm" onClick={() => setPayableModal(true)}>Nueva obligación</Button>}
            />
          ) : (
            <Table>
              <thead className="bg-ink-50/70">
                <tr><Th>Beneficiario</Th><Th>Concepto</Th><Th>Origen</Th><Th>Vencimiento</Th><Th className="text-right">Total</Th><Th className="text-right">Pendiente</Th><Th>Estado</Th><Th /></tr>
              </thead>
              <tbody>
                {(obligations.data ?? []).map((item) => {
                  const late = item.due_date && new Date(`${item.due_date}T23:59:59`) < new Date();
                  return (
                    <tr key={`${item.source}-${item.obligation_id}`} className="table-row">
                      <Td>
                        <p className="text-xs font-semibold text-ink-800">{item.beneficiary_name}</p>
                        <p className="text-[10px] capitalize text-ink-400">{item.beneficiary_type === 'third_party' ? 'Tercero' : item.beneficiary_type === 'supplier' ? 'Proveedor' : 'Creador'}</p>
                      </Td>
                      <Td className="max-w-[320px] text-xs">{item.description}</Td>
                      <Td><Badge tone={item.source === 'settlement' ? 'brand' : 'neutral'}>{item.source === 'settlement' ? 'Liquidación histórica' : 'Obligación'}</Badge></Td>
                      <Td className={cn('text-xs', late && 'font-medium text-red-600')}>{item.due_date ? formatDate(item.due_date) : 'Sin fecha'}{late && <span className="block text-[10px]">Vencida</span>}</Td>
                      <Td className="text-right text-xs tabular-nums">{formatMoney(item.amount_cents, item.currency)}</Td>
                      <Td className="text-right font-semibold tabular-nums">{formatMoney(item.pending_cents, item.currency)}</Td>
                      <Td><Badge tone={item.status === 'partial' ? 'warning' : 'info'}>{item.status === 'partial' ? 'Parcial' : 'Pendiente'}</Badge></Td>
                      <Td className="text-right">
                        {canWrite && (
                          <Button size="sm" variant="outline" onClick={() => setPayTarget(item)}>Pagar</Button>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )
        )}

        {tab === 'history' && (
          (payments.data ?? []).length === 0 ? (
            <EmptyState icon={<Receipt className="h-5 w-5" />} title="Sin pagos registrados" description="Cada pago conserva cuenta, fecha, referencia y comprobante." />
          ) : (
            <Table>
              <thead className="bg-ink-50/70">
                <tr><Th>Fecha</Th><Th>Beneficiario</Th><Th>Origen</Th><Th>Cuenta</Th><Th>Referencia</Th><Th className="text-right">Monto</Th><Th>Estado</Th><Th /></tr>
              </thead>
              <tbody>
                {(payments.data ?? []).map((payment) => (
                  <tr key={payment.id} className="table-row">
                    <Td className="whitespace-nowrap text-xs text-ink-500">{formatDateTime(payment.paid_at)}</Td>
                    <Td className="text-xs font-medium text-ink-800">{payment.beneficiary_name}</Td>
                    <Td><Badge tone={payment.source === 'settlement' ? 'brand' : 'neutral'}>{payment.source === 'settlement' ? 'Liquidación' : payment.source === 'payable' ? 'Obligación' : 'Manual'}</Badge></Td>
                    <Td className="text-xs">{payment.financial_accounts?.name ?? '—'}</Td>
                    <Td className="font-mono text-[11px] text-ink-500">{payment.reference ?? '—'}</Td>
                    <Td className="text-right font-medium tabular-nums">{formatMoney(payment.amount_cents, payment.currency)}</Td>
                    <Td>{payment.status === 'void' ? <Badge tone="neutral">Anulado</Badge> : <Badge tone="success">Registrado</Badge>}</Td>
                    <Td className="text-right">
                      {canWrite && payment.status === 'posted' && (
                        <button onClick={() => setVoidTarget(payment)} className="inline-flex items-center gap-1 text-[11px] text-ink-400 hover:text-red-600">
                          <Undo2 className="h-3 w-3" /> Anular
                        </button>
                      )}
                      {paymentDocuments.has(payment.id) && (
                        <Link
                          to={`/documentos/${paymentDocuments.get(payment.id)}/imprimir`}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-3 inline-flex items-center gap-1 text-[11px] text-ink-400 hover:text-brand-700"
                          title="Ver comprobante de pago"
                        >
                          <FileText className="h-3 w-3" /> Comprobante
                        </Link>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )
        )}
      </Card>

      {(payables.data ?? []).length > 0 && (
        <Card className="mt-4" title="Obligaciones registradas" description="Incluye las que ya están pagadas o parcialmente pagadas." bodyClassName="p-0">
          <Table>
            <thead className="bg-ink-50/70"><tr><Th>Beneficiario</Th><Th>Concepto</Th><Th>Vence</Th><Th className="text-right">Total</Th><Th className="text-right">Pagado</Th><Th>Estado</Th></tr></thead>
            <tbody>
              {(payables.data ?? []).map((payable) => (
                <tr key={payable.id} className="table-row">
                  <Td className="text-xs font-medium text-ink-800">{payable.beneficiary_name}</Td>
                  <Td className="text-xs">{payable.description}</Td>
                  <Td className="text-xs text-ink-500">{payable.due_date ? formatDate(payable.due_date) : '—'}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(payable.amount_cents, payable.currency)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(payable.paid_cents, payable.currency)}</Td>
                  <Td><Badge tone={payable.status === 'paid' ? 'success' : payable.status === 'partial' ? 'warning' : payable.status === 'void' ? 'neutral' : 'info'}>{PAYABLE_STATUS[payable.status]}</Badge></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <div className="mt-3 flex items-start gap-2 rounded-xl border border-ink-200 bg-surface px-4 py-3 text-[11px] text-ink-500">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
        <span>Los pagos no se borran: se anulan mediante reverso para conservar la trazabilidad. Un pago duplicado se bloquea por referencia y por el estado de la obligación.</span>
      </div>

      {payableModal && (
        <PayableModal
          workspaceId={workspaceId}
          creators={creators.data ?? []}
          onClose={() => setPayableModal(false)}
          onSaved={() => { setPayableModal(false); invalidate(); }}
        />
      )}
      {payTarget && accounts.data && (
        <PaymentModal
          obligation={payTarget}
          accounts={accounts.data}
          onClose={() => setPayTarget(null)}
          onSaved={() => { setPayTarget(null); invalidate(); }}
        />
      )}
      <ConfirmDialog
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Anular pago"
        message={(
          <div className="mt-2 space-y-2">
            <p>Se reversará el movimiento financiero y se restaurará el saldo de la obligación. El pago original se conserva como anulado.</p>
            <Input value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Motivo de anulación" />
          </div>
        )}
        confirmLabel="Anular pago"
        loading={voiding}
        onConfirm={async () => {
          if (!voidTarget) return;
          setVoiding(true);
          try {
            await voidPayment(voidTarget.id, voidReason);
            toast.success('Pago anulado y movimiento reversado');
            setVoidTarget(null);
            invalidate();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo anular');
          } finally {
            setVoiding(false);
          }
        }}
      />
    </div>
  );
}

const PAYABLE_STATUS: Record<string, string> = {
  pending: 'Pendiente', partial: 'Parcial', paid: 'Pagada', void: 'Anulada'
};

function PayableModal({ workspaceId, creators, onClose, onSaved }: {
  workspaceId: string; creators: Creator[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [beneficiaryType, setBeneficiaryType] = useState<'creator' | 'supplier' | 'third_party'>('supplier');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [creatorId, setCreatorId] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('COP');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  return (
    <Modal open onClose={onClose} title="Nueva obligación" description="Registra una deuda, un pago pendiente o un anticipo por pagar."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={async () => {
        const cents = parseAmountToCents(amount);
        if (!beneficiaryName.trim() || !description.trim()) return toast.error('Completa beneficiario y concepto.');
        if (cents <= 0) return toast.error('El monto debe ser mayor que cero.');
        setSaving(true);
        try {
          await createPayable({
            workspaceId, beneficiaryType, beneficiaryName, description, amountCents: cents,
            currency, dueDate: dueDate || null, creatorId: creatorId || null, notes
          });
          toast.success('Obligación registrada');
          onSaved();
        } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo registrar'); } finally { setSaving(false); }
      }}>Guardar obligación</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tipo de beneficiario">
          <Select value={beneficiaryType} onChange={(e) => setBeneficiaryType(e.target.value as typeof beneficiaryType)}>
            <option value="supplier">Proveedor</option>
            <option value="creator">Creador</option>
            <option value="third_party">Tercero</option>
          </Select>
        </Field>
        {beneficiaryType === 'creator' ? (
          <Field label="Creador">
            <Select value={creatorId} onChange={(e) => {
              setCreatorId(e.target.value);
              setBeneficiaryName(creators.find((creator) => creator.id === e.target.value)?.name ?? beneficiaryName);
            }}>
              <option value="">Escribe el nombre abajo</option>
              {creators.map((creator) => <option key={creator.id} value={creator.id}>{creator.name}</option>)}
            </Select>
          </Field>
        ) : <div />}
        <Field label="Beneficiario" required className="sm:col-span-2">
          <Input value={beneficiaryName} onChange={(e) => setBeneficiaryName(e.target.value)} placeholder="Nombre de la persona o empresa" />
        </Field>
        <Field label="Concepto" required className="sm:col-span-2">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Servicio de diseño, comisión, anticipo…" />
        </Field>
        <Field label="Monto" required><Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0,00" /></Field>
        <Field label="Moneda"><Select value={currency} onChange={(e) => setCurrency(e.target.value)}>{['COP','USD','EUR','MXN'].map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
        <Field label="Vencimiento"><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
        <Field label="Notas"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" /></Field>
      </div>
    </Modal>
  );
}

function PaymentModal({ obligation, accounts, onClose, onSaved }: {
  obligation: PaymentObligation; accounts: AccountBalance[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const validAccounts = accounts.filter((account) => account.currency === obligation.currency);
  const [accountId, setAccountId] = useState(validAccounts[0]?.account_id ?? '');
  const [amount, setAmount] = useState((obligation.pending_cents / 100).toFixed(2));
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState('bank');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const isSettlement = obligation.source === 'settlement';

  return (
    <Modal open onClose={onClose} title={isSettlement ? 'Pagar participación de creador' : 'Registrar pago'}
      description={`${obligation.beneficiary_name} · ${obligation.description}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={async () => {
        const cents = parseAmountToCents(amount);
        if (!accountId) return toast.error('Selecciona una cuenta en ' + obligation.currency + '.');
        if (cents <= 0) return toast.error('El monto debe ser mayor que cero.');
        if (isSettlement && cents !== obligation.pending_cents) return toast.error('El pago de una liquidación debe ser por el total pendiente.');
        if (!isSettlement && cents > obligation.pending_cents) return toast.error('El pago supera el saldo pendiente.');
        setSaving(true);
        try {
          if (isSettlement && obligation.settlement_id) {
            await paySettlement(obligation.settlement_id, accountId, reference || `LIQ-${Date.now()}`, new Date(`${date}T12:00:00`).toISOString());
          } else {
            await payPayable({
              payableId: obligation.obligation_id, accountId, amountCents: cents,
              reference: reference || null, paidAt: new Date(`${date}T12:00:00`).toISOString(),
              method, notes
            });
          }
          toast.success('Pago registrado');
          onSaved();
        } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo registrar el pago'); } finally { setSaving(false); }
      }}>Registrar pago</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2 rounded-xl bg-ink-50 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-ink-500">Pendiente</span>
            <span className="text-base font-semibold tabular-nums text-ink-900">{formatMoney(obligation.pending_cents, obligation.currency)}</span>
          </div>
        </div>
        <Field label="Cuenta de pago" required>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Selecciona…</option>
            {validAccounts.map((account) => <option key={account.account_id} value={account.account_id}>{account.name} · {formatMoney(account.balance_cents, account.currency)}</option>)}
          </Select>
          {!validAccounts.length && <p className="mt-1 text-[11px] text-red-600">No hay una cuenta activa en {obligation.currency}. Crea una en Finanzas.</p>}
        </Field>
        <Field label="Monto" required>
          <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" disabled={isSettlement} />
        </Field>
        <Field label="Fecha"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Método">
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="bank">Transferencia bancaria</option>
            <option value="cash">Efectivo</option>
            <option value="wallet">Billetera digital</option>
            <option value="other">Otro</option>
          </Select>
        </Field>
        <Field label="Referencia" hint="Ayuda a evitar y detectar duplicados."><Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Nro. transferencia" /></Field>
        <Field label="Notas"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" /></Field>
      </div>
    </Modal>
  );
}
