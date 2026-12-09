import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calculator, Clock, Plus, Scale } from 'lucide-react';
import {
  Badge, Button, Card, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader,
  Stat, StatusBadge, Table, Td, Textarea, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  addPartnershipVersion, fetchCreators, fetchPartnership, fetchPartnershipVersions, fetchProducts,
  fetchSettlements, previewSettlement
} from '@/lib/api';
import { formatDate, formatMoney, formatPctFromBps, monthEndISO, monthStartISO, todayISO } from '@/lib/format';
import type { Partnership } from '@/types/models';
import { PartnershipModal } from './PartnershipsPage';

export function PartnershipDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { workspaceId, canWrite } = useWorkspace();
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [from] = useState(monthStartISO());
  const [to] = useState(monthEndISO());

  const partnership = useQuery({ queryKey: ['partnership', id], queryFn: () => fetchPartnership(id!), enabled: Boolean(id) });
  const versions = useQuery({ queryKey: ['partnership-versions', id], queryFn: () => fetchPartnershipVersions(id!), enabled: Boolean(id) });
  const products = useQuery({ queryKey: ['products', workspaceId], queryFn: () => fetchProducts(workspaceId) });
  const creators = useQuery({ queryKey: ['creators', workspaceId], queryFn: () => fetchCreators(workspaceId) });
  const settlements = useQuery({ queryKey: ['settlements', workspaceId], queryFn: () => fetchSettlements(workspaceId) });
  const preview = useQuery({
    queryKey: ['settlement-preview', id, from, to],
    queryFn: () => previewSettlement(id!, from, to),
    enabled: Boolean(id)
  });

  if (partnership.isLoading) return <LoadingBlock />;
  if (partnership.error) return <ErrorBlock message={(partnership.error as Error).message} />;
  const p = partnership.data!;
  const relatedProducts = (products.data ?? []).filter((product) => product.partnership_id === p.id);
  const relatedSettlements = (settlements.data ?? []).filter((settlement) => settlement.partnership_id === p.id);

  return (
    <div>
      <Link to="/asociaciones" className="mb-4 inline-flex items-center gap-1 text-xs text-ink-500 hover:text-ink-800">
        <ArrowLeft className="h-3.5 w-3.5" /> Volver a asociaciones
      </Link>

      <PageHeader
        title={p.name}
        description={`${p.creators?.name ?? 'Creador'} · ${formatDate(p.start_date)}${p.end_date ? ` → ${formatDate(p.end_date)}` : ''}`}
        actions={
          <div className="flex gap-2">
            {canWrite && <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>Editar</Button>}
            {canWrite && <Button size="sm" variant="outline" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setVersionOpen(true)}>Nueva versión</Button>}
            <Link to={`/liquidaciones?partnership=${p.id}`}><Button size="sm" icon={<Calculator className="h-3.5 w-3.5" />}>Liquidar</Button></Link>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Reparto operador" value={formatPctFromBps(p.operator_share_bps, 1)} hint="Sobre utilidad distribuible" icon={<Scale className="h-4 w-4" />} tone="brand" />
        <Stat label="Reparto creador" value={formatPctFromBps(p.creator_share_bps, 1)} hint="Sobre utilidad distribuible" />
        <Stat label="Capital operador" value={formatMoney(p.capital_operator_cents, p.currency)} hint={`Recuperado ${formatMoney(p.operator_capital_recovered_cents, p.currency)}`} />
        <Stat label="Capital creador" value={formatMoney(p.capital_creator_cents, p.currency)} hint={`Recuperado ${formatMoney(p.creator_capital_recovered_cents, p.currency)}`} />
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-[1.4fr_1fr]">
        <Card title={`Vista previa · ${formatDate(from)} a ${formatDate(to)}`} description="Cálculo reproducible con las reglas vigentes">
          {preview.isLoading ? <LoadingBlock label="Calculando…" /> : preview.error ? (
            <p className="text-xs text-amber-700">{(preview.error as Error).message}</p>
          ) : preview.data && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <PreviewMetric label="Ventas netas" value={formatMoney(preview.data.net_sales_cents, preview.data.currency)} />
                <PreviewMetric label="Gastos deducibles" value={formatMoney(preview.data.deductible_expenses_cents, preview.data.currency)} />
                <PreviewMetric label="Recuperación capital" value={formatMoney(preview.data.capital_recovery_cents, preview.data.currency)} />
                <PreviewMetric label="Distribuible" value={formatMoney(preview.data.distributable_cents, preview.data.currency)} strong />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-ink-50 px-3 py-2">
                  <p className="text-[11px] text-ink-500">Operador</p>
                  <p className="text-sm font-semibold">{formatMoney(preview.data.operator_total_cents, preview.data.currency)}</p>
                </div>
                <div className="rounded-lg bg-brand-50 px-3 py-2">
                  <p className="text-[11px] text-brand-700">Creador</p>
                  <p className="text-sm font-semibold text-brand-800">{formatMoney(preview.data.creator_total_cents, preview.data.currency)}</p>
                </div>
              </div>
              {preview.data.warnings.length > 0 && (
                <ul className="space-y-1 text-[11px] text-amber-700">
                  {preview.data.warnings.map((warning) => <li key={warning}>• {warning}</li>)}
                </ul>
              )}
            </div>
          )}
        </Card>

        <Card title="Condiciones vigentes">
          <div className="space-y-3 text-sm">
            <Row label="Estado" value={<StatusBadge status={p.status} />} />
            <Row label="Moneda" value={p.currency} />
            <Row label="Versiones" value={String(versions.data?.length ?? 0)} />
            <Row label="Productos" value={String(relatedProducts.length)} />
            <Row label="Liquidaciones" value={String(relatedSettlements.length)} />
          </div>
          {p.notes && <p className="mt-4 rounded-lg bg-ink-50 p-3 text-xs leading-relaxed text-ink-600">{p.notes}</p>}
        </Card>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <Card title="Historial de versiones" description="Las reglas históricas se conservan para cada liquidación" bodyClassName="p-0">
          {(versions.data ?? []).length === 0 ? (
            <EmptyState icon={<Clock className="h-5 w-5" />} title="Sin versiones" description="Crea la primera versión de condiciones." />
          ) : (
            <Table>
              <thead className="bg-ink-50/70"><tr><Th>Versión</Th><Th>Vigente desde</Th><Th>Reparto</Th><Th>Reglas</Th><Th>Estado</Th></tr></thead>
              <tbody>
                {(versions.data ?? []).map((version) => (
                  <tr key={version.id} className="table-row">
                    <Td className="font-medium">v{version.version}</Td>
                    <Td className="text-xs">{formatDate(version.effective_from)}</Td>
                    <Td className="text-xs">{formatPctFromBps(version.operator_share_bps, 0)} / {formatPctFromBps(version.creator_share_bps, 0)}</Td>
                    <Td className="text-xs">{version.deduct_expenses ? 'Deduce gastos' : 'No deduce gastos'} · {version.recover_capital ? 'Recupera capital' : 'Sin recuperación'}</Td>
                    <Td>{version.is_current ? <Badge tone="success">vigente</Badge> : <Badge>histórica</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title="Productos" bodyClassName="p-0">
          {relatedProducts.length === 0 ? (
            <EmptyState title="Sin productos" description="Asocia productos desde el catálogo." />
          ) : (
            <ul className="divide-y divide-ink-100">
              {relatedProducts.map((product) => (
                <li key={product.id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-ink-800">{product.name}</p>
                    <p className="text-[11px] text-ink-400">{product.kind} · {product.hotmart_product_id ?? 'sin ID Hotmart'}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-ink-500">{product.price_cents ? formatMoney(product.price_cents, product.currency) : '—'}</p>
                    <StatusBadge status={product.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-3" title="Liquidaciones" bodyClassName="p-0">
        {relatedSettlements.length === 0 ? (
          <EmptyState title="Sin liquidaciones" description="Calcula el primer cierre de periodo." />
        ) : (
          <Table>
            <thead className="bg-ink-50/70"><tr><Th>Periodo</Th><Th className="text-right">Distribuible</Th><Th className="text-right">Creador</Th><Th>Estado</Th><Th /></tr></thead>
            <tbody>
              {relatedSettlements.map((settlement) => (
                <tr key={settlement.id} className="table-row">
                  <Td className="text-xs">{formatDate(settlement.period_start)} → {formatDate(settlement.period_end)}</Td>
                  <Td className="text-right tabular-nums">{formatMoney(settlement.distributable_cents, settlement.currency)}</Td>
                  <Td className="text-right tabular-nums">{formatMoney(settlement.creator_total_cents, settlement.currency)}</Td>
                  <Td><StatusBadge status={settlement.status} /></Td>
                  <Td className="text-right"><Link to={`/liquidaciones/${settlement.id}`} className="text-xs text-brand-700 hover:underline">Ver</Link></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {editOpen && (
        <PartnershipModal
          workspaceId={workspaceId}
          creators={creators.data ?? []}
          partnership={p}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            void queryClient.invalidateQueries({ queryKey: ['partnership', id] });
            void queryClient.invalidateQueries({ queryKey: ['partnerships'] });
          }}
        />
      )}
      {versionOpen && (
        <VersionModal
          partnership={p}
          onClose={() => setVersionOpen(false)}
          onSaved={() => {
            setVersionOpen(false);
            void queryClient.invalidateQueries({ queryKey: ['partnership', id] });
            void queryClient.invalidateQueries({ queryKey: ['partnership-versions', id] });
            void queryClient.invalidateQueries({ queryKey: ['settlement-preview', id] });
          }}
        />
      )}
    </div>
  );
}

function PreviewMetric({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <p className="text-[11px] text-ink-500">{label}</p>
      <p className={`text-sm tabular-nums ${strong ? 'font-semibold text-ink-950' : 'text-ink-800'}`}>{value}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-ink-100 pb-2 last:border-0">
      <span className="text-xs text-ink-500">{label}</span>
      <span className="text-xs font-medium text-ink-800">{value}</span>
    </div>
  );
}

function VersionModal({
  partnership, onClose, onSaved
}: { partnership: Partnership; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [operatorPct, setOperatorPct] = useState(partnership.operator_share_bps / 100);
  const [effective, setEffective] = useState(todayISO());
  const [deduct, setDeduct] = useState(true);
  const [recover, setRecover] = useState(true);
  const [notes, setNotes] = useState('');

  const mutation = useMutation({
    mutationFn: () => addPartnershipVersion({
      partnershipId: partnership.id,
      effectiveFrom: effective,
      operatorBps: Math.round(operatorPct * 100),
      creatorBps: Math.round((100 - operatorPct) * 100),
      deductExpenses: deduct,
      recoverCapital: recover,
      notes
    }),
    onSuccess: () => { toast.success('Nueva versión de condiciones creada'); onSaved(); },
    onError: (err: Error) => toast.error(err.message)
  });

  return (
    <Modal
      open onClose={onClose} title="Nueva versión de condiciones"
      description="Las liquidaciones anteriores conservan las reglas con las que se calcularon."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={() => mutation.mutate()} loading={mutation.isPending}>Crear versión</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="% Operador" hint={`Creador: ${(100 - operatorPct).toFixed(1)}%`}>
          <Input type="number" min={0} max={100} step={0.5} value={operatorPct} onChange={(e) => setOperatorPct(Number(e.target.value))} />
        </Field>
        <Field label="Vigente desde">
          <Input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-xs text-ink-600">
          <input type="checkbox" checked={deduct} onChange={(e) => setDeduct(e.target.checked)} className="h-4 w-4" /> Deducir gastos antes de repartir
        </label>
        <label className="flex items-center gap-2 text-xs text-ink-600">
          <input type="checkbox" checked={recover} onChange={(e) => setRecover(e.target.checked)} className="h-4 w-4" /> Recuperar capital aportado
        </label>
        <Field label="Notas del cambio" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Motivo del ajuste" />
        </Field>
      </div>
    </Modal>
  );
}
