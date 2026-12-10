import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, HandCoins, Plus } from 'lucide-react';
import {
  Button, Card, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader,
  Select, StatusBadge, Table, Td, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { createSettlement, fetchPartnerships, fetchSettlements, previewSettlement } from '@/lib/api';
import { formatDate, formatMoney, formatPctFromBps, monthEndISO, monthStartISO } from '@/lib/format';
import type { SettlementPreview } from '@/types/models';

export function SettlementsPage() {
  const { workspaceId, canWrite } = useWorkspace();
  const [params] = useSearchParams();
  const presetParam = params.get('partnership') ?? '';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [presetPartnership, setPresetPartnership] = useState(params.get('partnership') ?? '');

  const settlements = useQuery({ queryKey: ['settlements', workspaceId], queryFn: () => fetchSettlements(workspaceId) });
  const partnerships = useQuery({ queryKey: ['partnerships', workspaceId], queryFn: () => fetchPartnerships(workspaceId) });

  useEffect(() => {
    if (presetParam) {
      setPresetPartnership(presetParam);
      setModalOpen(true);
    }
  }, [presetParam]);

  const pendingByCurrency = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of settlements.data ?? []) {
      if (item.status !== 'approved') continue;
      map.set(item.currency, (map.get(item.currency) ?? 0) + item.creator_total_cents);
    }
    return Array.from(map.entries());
  }, [settlements.data]);

  if (settlements.isLoading) return <LoadingBlock label="Cargando liquidaciones…" />;
  if (settlements.error) return <ErrorBlock message={(settlements.error as Error).message} onRetry={() => { void settlements.refetch(); }} />;

  return (
    <div>
      <PageHeader
        title="Liquidaciones"
        description="Cierres reproducibles por asociación y periodo, con aprobación y pago trazables."
        actions={canWrite && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setModalOpen(true)}>Nueva liquidación</Button>}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-ink-200 bg-surface px-4 py-3">
        <HandCoins className="h-4 w-4 text-brand-600" />
        <span className="text-xs text-ink-500">Pendiente de pago a creadores</span>
        {pendingByCurrency.length === 0 ? (
          <span className="text-sm font-semibold text-ink-900">{formatMoney(0, 'USD')}</span>
        ) : pendingByCurrency.map(([currency, amount]) => (
          <span key={currency} className="text-sm font-semibold text-ink-900">{formatMoney(amount, currency)}</span>
        ))}
        <span className="ml-auto text-[11px] text-ink-400">Solo suma liquidaciones aprobadas y aún no pagadas.</span>
      </div>

      <Card bodyClassName="p-0">
        {settlements.data?.length === 0 ? (
          <EmptyState
            icon={<Calculator className="h-5 w-5" />}
            title="Sin liquidaciones"
            description="Calcula el primer cierre de periodo a partir de las ventas y gastos registrados."
            action={canWrite && <Button size="sm" onClick={() => setModalOpen(true)}>Calcular liquidación</Button>}
          />
        ) : (
          <Table>
            <thead className="bg-ink-50/70">
              <tr>
                <Th>Periodo</Th><Th>Asociación</Th><Th className="text-right">Neto</Th>
                <Th className="text-right">Distribuible</Th><Th className="text-right">Creador</Th>
                <Th>Estado</Th><Th />
              </tr>
            </thead>
            <tbody>
              {settlements.data?.map((settlement) => (
                <tr key={settlement.id} className="table-row">
                  <Td className="whitespace-nowrap text-xs">{formatDate(settlement.period_start)} → {formatDate(settlement.period_end)}</Td>
                  <Td>
                    <Link to={`/liquidaciones/${settlement.id}`} className="font-medium text-ink-800 hover:text-brand-700">
                      {settlement.partnerships?.name ?? 'Asociación'}
                    </Link>
                    <p className="text-[11px] text-ink-400">v{settlement.calculation?.version ?? '—'} · {settlement.currency}</p>
                  </Td>
                  <Td className="text-right tabular-nums">{formatMoney(settlement.net_sales_cents, settlement.currency)}</Td>
                  <Td className="text-right tabular-nums">{formatMoney(settlement.distributable_cents, settlement.currency)}</Td>
                  <Td className="text-right font-medium tabular-nums">{formatMoney(settlement.creator_total_cents, settlement.currency)}</Td>
                  <Td><StatusBadge status={settlement.status} /></Td>
                  <Td className="text-right"><Link to={`/liquidaciones/${settlement.id}`} className="text-xs text-brand-700 hover:underline">Abrir</Link></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {modalOpen && partnerships.data && (
        <NewSettlementModal
          partnerships={partnerships.data}
          preset={presetPartnership}
          onClose={() => setModalOpen(false)}
          onCreated={(id) => {
            setModalOpen(false);
            void queryClient.invalidateQueries({ queryKey: ['settlements'] });
            navigate(`/liquidaciones/${id}`);
          }}
        />
      )}
    </div>
  );
}

function NewSettlementModal({
  partnerships, preset, onClose, onCreated
}: {
  partnerships: { id: string; name: string; currency: string; status: string }[];
  preset: string; onClose: () => void; onCreated: (id: string) => void;
}) {
  const toast = useToast();
  const [partnershipId, setPartnershipId] = useState(preset || (partnerships[0]?.id ?? ''));
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(monthEndISO());
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<SettlementPreview | null>(null);
  const [creating, setCreating] = useState(false);

  const calculate = useMutation({
    mutationFn: () => previewSettlement(partnershipId, from, to),
    onSuccess: (data) => setPreview(data),
    onError: (err: Error) => toast.error(err.message)
  });

  const create = async () => {
    setCreating(true);
    try {
      const id = await createSettlement(partnershipId, from, to, notes || undefined);
      toast.success('Liquidación creada en borrador');
      onCreated(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Calcular liquidación" size="xl"
      description="El cálculo usa las ventas y gastos del periodo y congela las condiciones aplicadas."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          {!preview
            ? <Button onClick={() => calculate.mutate()} loading={calculate.isPending} icon={<Calculator className="h-4 w-4" />}>Calcular</Button>
            : <Button onClick={create} loading={creating}>Crear borrador</Button>}
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Asociación" className="sm:col-span-3">
          <Select value={partnershipId} onChange={(e) => { setPartnershipId(e.target.value); setPreview(null); }}>
            {partnerships.map((partnership) => <option key={partnership.id} value={partnership.id}>{partnership.name} · {partnership.currency}</option>)}
          </Select>
        </Field>
        <Field label="Desde">
          <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreview(null); }} />
        </Field>
        <Field label="Hasta">
          <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPreview(null); }} />
        </Field>
        <Field label="Notas">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
        </Field>
      </div>

      {preview && (
        <div className="mt-5 space-y-4">
          {preview.warnings.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {preview.warnings.map((warning) => <li key={warning}>• {warning}</li>)}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-ink-50 p-4 sm:grid-cols-4">
            <Preview label="Ventas brutas" value={formatMoney(preview.gross_sales_cents, preview.currency)} />
            <Preview label="Reembolsos" value={formatMoney(preview.refunds_cents, preview.currency)} />
            <Preview label="Comisiones" value={formatMoney(preview.fees_cents, preview.currency)} />
            <Preview label="Neto" value={formatMoney(preview.net_sales_cents, preview.currency)} strong />
            <Preview label="Gastos deducibles" value={formatMoney(preview.deductible_expenses_cents, preview.currency)} />
            <Preview label="Recuperación capital" value={formatMoney(preview.capital_recovery_cents, preview.currency)} />
            <Preview label="Distribuible" value={formatMoney(preview.distributable_cents, preview.currency)} strong />
            <Preview label="Ventas" value={String(preview.sales_count)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-ink-200 p-4">
              <p className="text-xs text-ink-500">Operador ({formatPctFromBps(preview.operator_share_bps, 1)})</p>
              <p className="mt-1 text-lg font-semibold">{formatMoney(preview.operator_total_cents, preview.currency)}</p>
              <p className="text-[11px] text-ink-400">Incluye reembolsos de gastos: {formatMoney(preview.operator_expenses_paid_cents, preview.currency)}</p>
            </div>
            <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
              <p className="text-xs text-brand-700">Creador ({formatPctFromBps(preview.creator_share_bps, 1)})</p>
              <p className="mt-1 text-lg font-semibold text-brand-800">{formatMoney(preview.creator_total_cents, preview.currency)}</p>
              <p className="text-[11px] text-brand-600">Incluye reembolsos de gastos: {formatMoney(preview.creator_expenses_paid_cents, preview.currency)}</p>
            </div>
          </div>
          {preview.lines.length > 0 && (
            <Table>
              <thead className="bg-ink-50"><tr><Th>Producto</Th><Th className="text-right">Neto</Th><Th className="text-right">Reparto op.</Th><Th className="text-right">Operador</Th><Th className="text-right">Creador</Th></tr></thead>
              <tbody>
                {preview.lines.map((line) => (
                  <tr key={line.product_name} className="table-row">
                    <Td className="text-xs">{line.product_name}</Td>
                    <Td className="text-right text-xs tabular-nums">{formatMoney(line.net_cents, preview.currency)}</Td>
                    <Td className="text-right text-xs">{formatPctFromBps(line.operator_bps, 0)}</Td>
                    <Td className="text-right text-xs tabular-nums">{formatMoney(line.operator_cents, preview.currency)}</Td>
                    <Td className="text-right text-xs tabular-nums">{formatMoney(line.creator_cents, preview.currency)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      )}
    </Modal>
  );
}

function Preview({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <p className="text-[11px] text-ink-500">{label}</p>
      <p className={`tabular-nums ${strong ? 'text-base font-semibold text-ink-950' : 'text-sm text-ink-800'}`}>{value}</p>
    </div>
  );
}
