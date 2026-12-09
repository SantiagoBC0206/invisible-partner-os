import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FileText, Lock, Printer, XCircle } from 'lucide-react';
import {
  Button, Card, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader,
  Stat, StatusBadge, Table, Td, Textarea, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  approveSettlement, fetchAccounts, fetchDocuments, fetchSettlement, fetchSettlementLines,
  paySettlement, voidSettlement
} from '@/lib/api';
import { formatDate, formatDateTime, formatMoney, formatPctFromBps, todayISO } from '@/lib/format';

export function SettlementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { workspaceId, canWrite } = useWorkspace();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [payOpen, setPayOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');

  const settlement = useQuery({ queryKey: ['settlement', id], queryFn: () => fetchSettlement(id!), enabled: Boolean(id) });
  const lines = useQuery({ queryKey: ['settlement-lines', id], queryFn: () => fetchSettlementLines(id!), enabled: Boolean(id) });
  const accounts = useQuery({ queryKey: ['accounts', workspaceId], queryFn: () => fetchAccounts(workspaceId) });
  const documents = useQuery({ queryKey: ['documents', workspaceId], queryFn: () => fetchDocuments(workspaceId) });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['settlement', id] });
    void queryClient.invalidateQueries({ queryKey: ['settlements'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['ledger'] });
    void queryClient.invalidateQueries({ queryKey: ['documents'] });
  };

  const approve = useMutation({
    mutationFn: () => approveSettlement(id!),
    onSuccess: () => { toast.success('Liquidación aprobada y bloqueada'); invalidate(); },
    onError: (err: Error) => toast.error(err.message)
  });

  const voidMutation = useMutation({
    mutationFn: () => voidSettlement(id!, voidReason || 'Sin motivo'),
    onSuccess: () => { toast.success('Liquidación anulada'); setVoidOpen(false); invalidate(); },
    onError: (err: Error) => toast.error(err.message)
  });

  if (settlement.isLoading) return <LoadingBlock />;
  if (settlement.error) return <ErrorBlock message={(settlement.error as Error).message} />;
  const s = settlement.data!;
  const receipt = (documents.data ?? []).find((doc) => doc.entity_type === 'settlement' && doc.entity_id === s.id);

  return (
    <div>
      <Link to="/liquidaciones" className="mb-4 inline-flex items-center gap-1 text-xs text-ink-500 hover:text-ink-800">
        <ArrowLeft className="h-3.5 w-3.5" /> Volver a liquidaciones
      </Link>

      <PageHeader
        title={`Liquidación ${s.partnerships?.name ?? ''}`}
        description={`${formatDate(s.period_start)} → ${formatDate(s.period_end)} · ${s.currency} · Versión ${s.calculation?.version ?? '—'}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={s.status} />
            {receipt && (
              <Link to={`/documentos/${receipt.id}/imprimir`}>
                <Button size="sm" variant="outline" icon={<Printer className="h-3.5 w-3.5" />}>Comprobante</Button>
              </Link>
            )}
            {canWrite && s.status === 'draft' && (
              <Button size="sm" icon={<CheckCircle2 className="h-3.5 w-3.5" />} loading={approve.isPending} onClick={() => approve.mutate()}>
                Aprobar
              </Button>
            )}
            {canWrite && s.status === 'approved' && (
              <Button size="sm" icon={<Lock className="h-3.5 w-3.5" />} onClick={() => setPayOpen(true)}>Registrar pago</Button>
            )}
            {canWrite && (s.status === 'draft' || s.status === 'approved') && (
              <Button size="sm" variant="ghost" onClick={() => setVoidOpen(true)}>Anular</Button>
            )}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Ventas netas" value={formatMoney(s.net_sales_cents, s.currency)} hint={`Bruto ${formatMoney(s.gross_sales_cents, s.currency)}`} />
        <Stat label="Distribuible" value={formatMoney(s.distributable_cents, s.currency)} hint={`Gastos ${formatMoney(s.deductible_expenses_cents, s.currency)} · Capital ${formatMoney(s.capital_recovery_cents, s.currency)}`} tone="brand" />
        <Stat label="Operador" value={formatMoney(s.operator_total_cents, s.currency)} hint={formatPctFromBps(s.calculation?.operator_share_bps ?? 0, 1)} />
        <Stat label="Creador" value={formatMoney(s.creator_total_cents, s.currency)} hint={formatPctFromBps(s.calculation?.creator_share_bps ?? 0, 1)} tone="success" />
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-[1.5fr_1fr]">
        <Card title="Composición del cálculo" description="Valores congelados al momento de crear el borrador">
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <Line label="Ventas brutas" value={formatMoney(s.gross_sales_cents, s.currency)} />
            <Line label="Reembolsos y contracargos" value={`− ${formatMoney(s.refunds_cents, s.currency)}`} />
            <Line label="Comisiones de plataforma" value={`− ${formatMoney(s.fees_cents, s.currency)}`} />
            <Line label="Ventas netas" value={formatMoney(s.net_sales_cents, s.currency)} strong />
            <Line label="Gastos deducibles" value={`− ${formatMoney(s.deductible_expenses_cents, s.currency)}`} />
            <Line label="Recuperación de capital" value={`− ${formatMoney(s.capital_recovery_cents, s.currency)}`} />
            <Line label="Utilidad distribuible" value={formatMoney(s.distributable_cents, s.currency)} strong />
            <Line label="Participación operador" value={formatMoney(s.operator_share_cents, s.currency)} />
            <Line label="Participación creador" value={formatMoney(s.creator_share_cents, s.currency)} />
            <Line label="Gastos pagados por operador" value={`+ ${formatMoney(s.operator_expenses_paid_cents, s.currency)}`} />
            <Line label="Gastos pagados por creador" value={`+ ${formatMoney(s.creator_expenses_paid_cents, s.currency)}`} />
            <Line label="Total a pagar al creador" value={formatMoney(s.creator_total_cents, s.currency)} strong />
          </dl>
          {s.notes && <p className="mt-4 rounded-lg bg-ink-50 p-3 text-xs text-ink-600">{s.notes}</p>}
        </Card>

        <Card title="Trazabilidad">
          <div className="space-y-3 text-xs">
            <Trace label="Creada" value={formatDateTime(s.created_at)} />
            <Trace label="Aprobada" value={s.approved_at ? formatDateTime(s.approved_at) : 'Pendiente'} />
            <Trace label="Pagada" value={s.paid_at ? formatDateTime(s.paid_at) : 'Pendiente'} />
            <Trace label="Referencia de pago" value={s.payment_reference ?? '—'} />
            <Trace label="Versión de condiciones" value={s.calculation?.version ? `v${s.calculation.version}` : '—'} />
          </div>
          {s.status === 'paid' && (
            <div className="mt-4 flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Liquidación pagada. No puede pagarse de nuevo ni editarse; cualquier corrección requiere ajuste o reliquidación.
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-3" title="Detalle por producto" bodyClassName="p-0">
        {lines.isLoading ? <LoadingBlock /> : (
          <Table>
            <thead className="bg-ink-50/70">
              <tr><Th>Producto</Th><Th className="text-right">Bruto</Th><Th className="text-right">Reembolsos</Th><Th className="text-right">Comisiones</Th><Th className="text-right">Neto</Th><Th className="text-right">Distribuible</Th><Th className="text-right">Operador</Th><Th className="text-right">Creador</Th></tr>
            </thead>
            <tbody>
              {(lines.data ?? []).map((line) => (
                <tr key={line.id} className="table-row">
                  <Td className="text-xs font-medium text-ink-800">{line.product_name}<span className="ml-1 text-[10px] text-ink-400">{formatPctFromBps(line.operator_share_bps, 0)} op.</span></Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(line.gross_cents, s.currency)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(line.refunds_cents, s.currency)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(line.fees_cents, s.currency)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(line.net_cents, s.currency)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(line.distributable_cents, s.currency)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(line.operator_cents, s.currency)}</Td>
                  <Td className="text-right text-xs font-medium tabular-nums">{formatMoney(line.creator_cents, s.currency)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {payOpen && (
        <PayModal
          settlementId={s.id}
          currency={s.currency}
          amount={s.creator_total_cents}
          accounts={(accounts.data ?? []).filter((account) => account.currency === s.currency)}
          onClose={() => setPayOpen(false)}
          onPaid={() => { setPayOpen(false); invalidate(); }}
        />
      )}
      <Modal
        open={voidOpen} onClose={() => setVoidOpen(false)} title="Anular liquidación"
        footer={<><Button variant="ghost" onClick={() => setVoidOpen(false)}>Cancelar</Button><Button variant="danger" loading={voidMutation.isPending} onClick={() => voidMutation.mutate()} icon={<XCircle className="h-4 w-4" />}>Anular</Button></>}
      >
        <p className="mb-3 text-sm text-ink-600">La liquidación se conserva con estado anulado. Escribe el motivo para la auditoría.</p>
        <Field label="Motivo" required>
          <Textarea value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Ej. periodo equivocado" />
        </Field>
      </Modal>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-ink-100 pb-1.5">
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className={`text-xs tabular-nums ${strong ? 'font-semibold text-ink-950' : 'text-ink-800'}`}>{value}</dd>
    </div>
  );
}

function Trace({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-ink-100 pb-2 last:border-0">
      <span className="text-ink-500">{label}</span>
      <span className="text-right font-medium text-ink-800">{value}</span>
    </div>
  );
}

function PayModal({
  settlementId, currency, amount, accounts, onClose, onPaid
}: {
  settlementId: string; currency: string; amount: number;
  accounts: { account_id: string; name: string; balance_cents: number }[];
  onClose: () => void; onPaid: () => void;
}) {
  const toast = useToast();
  const [accountId, setAccountId] = useState(accounts[0]?.account_id ?? '');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!accountId) return toast.error('Selecciona una cuenta de pago.');
    if (!reference.trim()) return toast.error('Escribe una referencia de pago.');
    setSaving(true);
    try {
      await paySettlement(settlementId, accountId, reference.trim(), new Date(`${date}T12:00:00`).toISOString());
      toast.success('Pago registrado y comprobante generado');
      onPaid();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo registrar el pago');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Registrar pago al creador"
      description={`Se debitará ${formatMoney(amount, currency)} de la cuenta seleccionada.`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Confirmar pago</Button></>}
    >
      <div className="space-y-3">
        {accounts.length === 0 ? (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            No tienes una cuenta en {currency}. Crea una en Finanzas → Cuentas antes de pagar.
          </p>
        ) : (
          <Field label="Cuenta de pago" required>
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((account) => (
                <option key={account.account_id} value={account.account_id}>
                  {account.name} · saldo {formatMoney(account.balance_cents, currency)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Referencia bancaria" required>
          <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Número de transferencia" />
        </Field>
        <Field label="Fecha del pago">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="flex items-center gap-2 rounded-lg bg-ink-50 p-3 text-xs text-ink-500">
          <FileText className="h-4 w-4 shrink-0" />
          Al confirmar se crea el movimiento de salida y un comprobante de liquidación con consecutivo.
        </div>
      </div>
    </Modal>
  );
}
