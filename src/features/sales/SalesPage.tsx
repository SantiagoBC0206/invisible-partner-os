import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote, Check, Download, FileUp, Plus, RefreshCw, RotateCcw, Search, ShoppingBag, Tag, Trash2, Upload
} from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal,
  PageHeader, Select, StatusBadge, Table, Tabs, Td, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  fetchAccounts, fetchPartnerships, fetchProducts, fetchSales, importSales, reassignSale,
  registerSale, registerSaleRefund, runHotmartSync, safeDelete, updateSaleFunding, updateSaleStatus
} from '@/lib/api';
import { parseCsv, downloadCsvTemplate } from '@/lib/csv';
import { formatDate, formatMoney, parseAmountToCents, todayISO, monthStartISO } from '@/lib/format';
import type { AccountBalance, Product, Sale, SaleStatus } from '@/types/models';

type TabValue = 'all' | 'review';

export function SalesPage() {
  const { workspaceId, canWrite, isAdmin } = useWorkspace();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<TabValue>(searchParams.get('review') === '1' ? 'review' : 'all');
  const [status, setStatus] = useState<SaleStatus | 'all'>('all');
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(todayISO());
  const [search, setSearch] = useState('');
  const [saleModal, setSaleModal] = useState(false);
  const [importModal, setImportModal] = useState(false);
  const [syncModal, setSyncModal] = useState(false);
  const [reassign, setReassign] = useState<Sale | null>(null);
  const [refund, setRefund] = useState<Sale | null>(null);
  const [funding, setFunding] = useState<Sale | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Sale | null>(null);
  const [deleteReason, setDeleteReason] = useState('Venta registrada por error');
  const [deleting, setDeleting] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundAccount, setRefundAccount] = useState('');
  const [refundReason, setRefundReason] = useState('Reembolso parcial solicitado por el comprador');
  const [refunding, setRefunding] = useState(false);

  const { data: sales, isLoading, error, refetch } = useQuery({
    queryKey: ['sales', workspaceId, from, to, status, tab],
    queryFn: () => fetchSales(workspaceId, {
      from, to, status, reviewOnly: tab === 'review'
    })
  });

  const { data: products } = useQuery({ queryKey: ['products', workspaceId], queryFn: () => fetchProducts(workspaceId) });
  const { data: partnerships } = useQuery({ queryKey: ['partnerships', workspaceId], queryFn: () => fetchPartnerships(workspaceId) });
  const { data: accounts } = useQuery({ queryKey: ['accounts', workspaceId], queryFn: () => fetchAccounts(workspaceId) });

  const filtered = useMemo(() => {
    const list = sales ?? [];
    if (!search.trim()) return list;
    const needle = search.toLowerCase();
    return list.filter((sale) =>
      [sale.buyer_name, sale.buyer_email, sale.transaction_code, sale.external_id, sale.products?.name]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    );
  }, [sales, search]);

  const reviewCount = (sales ?? []).filter((sale) => sale.classification_status === 'review').length;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['sales'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['ledger'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
  };

  const statusMutation = useMutation({
    mutationFn: ({ id, next }: { id: string; next: SaleStatus }) => updateSaleStatus(id, next),
    onSuccess: () => { toast.success('Estado de la venta actualizado'); invalidate(); },
    onError: (err: Error) => toast.error(err.message)
  });

  if (isLoading) return <LoadingBlock label="Cargando ventas…" />;
  if (error) return <ErrorBlock message={(error as Error).message} onRetry={() => { void refetch(); }} />;

  return (
    <div>
      <PageHeader
        title="Ventas"
        description="Registro comercial centralizado, conciliado con el libro financiero."
        actions={canWrite && (
          <>
            <Button variant="outline" size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setSyncModal(true)}>
              Sincronizar Hotmart
            </Button>
            <Button variant="outline" size="sm" icon={<FileUp className="h-3.5 w-3.5" />} onClick={() => setImportModal(true)}>
              Importar CSV
            </Button>
            <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setSaleModal(true)}>
              Registrar venta
            </Button>
          </>
        )}
      />

      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
          <Tabs
            value={tab}
            onChange={(value) => setTab(value)}
            tabs={[
              { value: 'all', label: 'Todas' },
              { value: 'review', label: 'Por revisar', count: reviewCount }
            ]}
          />
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar comprador o código" className="h-8 w-56 pl-8 text-xs" />
          </div>
          <div className="flex items-center gap-1.5">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 w-36 text-xs" />
            <span className="text-xs text-ink-400">a</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 w-36 text-xs" />
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value as SaleStatus | 'all')} className="h-8 w-40 text-xs">
            <option value="all">Todos los estados</option>
            <option value="approved">Aprobadas</option>
            <option value="pending">Pendientes</option>
            <option value="partially_refunded">Reembolsadas parcialmente</option>
            <option value="refunded">Reembolsadas</option>
            <option value="chargeback">Contracargos</option>
            <option value="canceled">Canceladas</option>
          </Select>
          <span className="ml-auto text-xs text-ink-400">{filtered.length} registros</span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag className="h-5 w-5" />}
            title={tab === 'review' ? 'No hay ventas por revisar' : 'Sin ventas en el periodo'}
            description={tab === 'review'
              ? 'Todas las ventas tienen producto y asociación asignados.'
              : 'Registra una venta manual o importa el historial de Hotmart.'}
          />
        ) : (
          <Table>
            <thead className="bg-ink-50/70">
              <tr>
                <Th>Fecha</Th>
                <Th>Producto / Asociación</Th>
                <Th>Comprador</Th>
                <Th className="text-right">Bruto</Th>
                <Th className="text-right">Comisión</Th>
                <Th className="text-right">Neto</Th>
                <Th>Estado</Th>
                <Th>Fuente</Th>
                <Th>Fondos</Th>
                <Th className="text-right">Acciones</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((sale) => (
                <tr key={sale.id} className="table-row">
                  <Td className="whitespace-nowrap text-xs text-ink-500">{formatDate(sale.sale_date)}</Td>
                  <Td>
                    <p className="font-medium text-ink-800">{sale.products?.name ?? 'Sin clasificar'}</p>
                    <p className="text-[11px] text-ink-400">{sale.partnerships?.name ?? sale.review_reason ?? 'Pendiente de asignar'}</p>
                  </Td>
                  <Td>
                    <p className="text-xs text-ink-700">{sale.buyer_name ?? '--'}</p>
                    <p className="text-[11px] text-ink-400">{sale.buyer_email ?? sale.transaction_code ?? ''}</p>
                  </Td>
                  <Td className="text-right tabular-nums">
                    {formatMoney(sale.gross_cents, sale.currency)}
                    {(sale.refund_cents ?? 0) > 0 && (
                      <span className="block text-[10px] font-normal text-red-500">
                        − {formatMoney(sale.refund_cents, sale.currency)}
                      </span>
                    )}
                  </Td>
                  <Td className="text-right text-xs tabular-nums text-ink-500">{formatMoney(sale.fee_cents + sale.affiliate_cents, sale.currency)}</Td>
                  <Td className="text-right font-medium tabular-nums">
                    {formatMoney(
                      (sale.refund_cents ?? 0) >= sale.gross_cents
                        ? 0
                        : sale.net_cents - (sale.refund_cents ?? 0),
                      sale.currency
                    )}
                  </Td>
                  <Td><StatusBadge status={sale.status} /></Td>
                  <Td>
                    <div className="flex items-center gap-1">
                      <Badge tone={sale.source === 'hotmart' ? 'brand' : 'neutral'}>{sale.source}</Badge>
                      {sale.classification_status === 'review' && <Badge tone="warning">revisar</Badge>}
                    </div>
                  </Td>
                  <Td><StatusBadge status={sale.hotmart_funding_status} /></Td>
                  <Td className="text-right">
                    {canWrite && (
                      <div className="flex justify-end gap-1">
                        {sale.classification_status === 'review' && (
                          <button title="Asignar producto" onClick={() => setReassign(sale)} className="rounded p-1.5 text-amber-600 hover:bg-amber-50">
                            <Tag className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {sale.status === 'pending' && (
                          <button title="Aprobar" onClick={() => statusMutation.mutate({ id: sale.id, next: 'approved' })} className="rounded p-1.5 text-emerald-600 hover:bg-emerald-50">
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {(sale.status === 'approved' || sale.status === 'partially_refunded') && (
                          <button title="Registrar reembolso" onClick={() => {
                            setRefund(sale);
                            setRefundAmount(sale.status === 'partially_refunded'
                              ? ''
                              : ((sale.gross_cents - (sale.refund_cents ?? 0)) / 100).toFixed(2));
                            setRefundReason('Reembolso parcial solicitado por el comprador');
                            setRefundAccount('');
                          }} className="rounded p-1.5 text-red-500 hover:bg-red-50">
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {sale.status === 'approved' && (
                          <button title="Hito de fondos" onClick={() => setFunding(sale)} className="rounded p-1.5 text-sky-600 hover:bg-sky-50">
                            <Banknote className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isAdmin && (
                          <button title="Eliminar o anular venta" onClick={() => setDeleteTarget(sale)} className="rounded p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <p className="mt-3 text-xs text-ink-400">
        Una venta sin producto o asociación identificable nunca se asigna automáticamente: queda en la bandeja de revisión.
      </p>

      {saleModal && products && partnerships && (
        <SaleFormModal
          workspaceId={workspaceId}
          products={products}
          onClose={() => setSaleModal(false)}
          onSaved={() => { setSaleModal(false); invalidate(); }}
        />
      )}
      {importModal && products && (
        <ImportModal
          workspaceId={workspaceId}
          products={products}
          onClose={() => setImportModal(false)}
          onImported={() => { setImportModal(false); invalidate(); }}
        />
      )}
      {syncModal && (
        <SyncModal
          workspaceId={workspaceId}
          onClose={() => setSyncModal(false)}
          onSynced={() => { setSyncModal(false); invalidate(); }}
        />
      )}
      {funding && (
        <FundingModal
          sale={funding}
          onClose={() => setFunding(null)}
          onSaved={() => { setFunding(null); invalidate(); }}
        />
      )}
      {reassign && products && (
        <ReassignModal
          sale={reassign}
          products={products}
          onClose={() => setReassign(null)}
          onSaved={() => { setReassign(null); invalidate(); }}
        />
      )}
      <Modal
        open={Boolean(refund)}
        onClose={() => setRefund(null)}
        title="Registrar reembolso"
        description={refund?.status === 'partially_refunded'
          ? 'Registra el importe adicional verificado. El acumulado se suma al reembolso ya conciliado y se contabiliza solo la diferencia.'
          : 'Puede ser total o parcial. Se registra la salida en el libro y se conserva el ingreso original.'}
        footer={(
          <>
            <Button variant="ghost" onClick={() => setRefund(null)}>Cancelar</Button>
            <Button
              loading={refunding}
              onClick={async () => {
                if (!refund) return;
                const cents = parseAmountToCents(refundAmount);
                const pending = refund.gross_cents - (refund.refund_cents ?? 0);
                if (cents <= 0) return toast.error('El monto debe ser mayor que cero.');
                if (cents > pending) return toast.error(`El máximo reembolsable es ${formatMoney(pending, refund.currency)}.`);
                setRefunding(true);
                try {
                  await registerSaleRefund({
                    saleId: refund.id,
                    amountCents: cents,
                    reason: refundReason,
                    accountId: refundAccount || null
                  });
                  toast.success(cents >= pending ? 'Venta reembolsada por completo' : 'Reembolso parcial registrado');
                  setRefund(null);
                  invalidate();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'No se pudo registrar el reembolso');
                } finally {
                  setRefunding(false);
                }
              }}
            >
              Registrar reembolso
            </Button>
          </>
        )}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-ink-50 p-3 text-xs text-ink-600 sm:col-span-2">
            <p className="font-medium text-ink-800">{refund?.buyer_name ?? 'Comprador'} · {refund?.products?.name ?? 'Sin producto'}</p>
            <p className="mt-1">
              Bruto {refund ? formatMoney(refund.gross_cents, refund.currency) : '—'} ·
              Reembolsado {refund ? formatMoney(refund.refund_cents ?? 0, refund.currency) : '—'} ·
              Disponible {refund ? formatMoney(refund.gross_cents - (refund.refund_cents ?? 0), refund.currency) : '—'}
            </p>
          </div>
          <Field
            label={refund?.status === 'partially_refunded' ? 'Importe adicional a conciliar' : 'Monto a reembolsar'}
            required
          >
            <Input value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Cuenta de salida" hint="Si la dejas vacía, el reembolso queda como devengo.">
            <Select value={refundAccount} onChange={(e) => setRefundAccount(e.target.value)}>
              <option value="">Sin cuenta</option>
              {(accounts ?? []).filter((account: AccountBalance) => account.currency === refund?.currency).map((account: AccountBalance) => (
                <option key={account.account_id} value={account.account_id}>{account.name} · {account.currency}</option>
              ))}
            </Select>
          </Field>
          <Field label="Motivo" className="sm:col-span-2">
            <Input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="Motivo del reembolso" />
          </Field>
        </div>
      </Modal>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Eliminar o anular venta"
        message={(
          <div className="mt-3 space-y-2">
            <p>
              {deleteTarget?.products?.name ?? 'Esta venta'} · {formatMoney(deleteTarget?.gross_cents, deleteTarget?.currency)}.
              Si la venta ya generó movimientos financieros, se anulará con reverso y se conservará en el historial.
              Si no, se eliminará físicamente. La referencia externa se mantiene para que Hotmart no la reimporte.
            </p>
            <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Motivo" />
          </div>
        )}
        confirmLabel="Eliminar / anular"
        loading={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            const result = await safeDelete(workspaceId, 'sale', deleteTarget.id, deleteReason);
            toast.success(result.message);
            setDeleteTarget(null);
            invalidate();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo eliminar la venta');
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
function SaleFormModal({
  workspaceId, products, onClose, onSaved
}: { workspaceId: string; products: Product[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const product = products.find((p) => p.id === productId);
  const [gross, setGross] = useState('');
  const [fee, setFee] = useState('');
  const [affiliate, setAffiliate] = useState('');
  const [currency, setCurrency] = useState(product?.currency ?? 'USD');
  const [status, setStatus] = useState<SaleStatus>('approved');
  const [date, setDate] = useState(todayISO());
  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [coupon, setCoupon] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const grossCents = parseAmountToCents(gross);
    const feeCents = parseAmountToCents(fee);
    const affiliateCents = parseAmountToCents(affiliate);
    if (!productId) return toast.error('Selecciona un producto.');
    if (grossCents <= 0) return toast.error('El valor bruto debe ser mayor que cero.');
    if (feeCents + affiliateCents > grossCents) return toast.error('Las comisiones superan el valor bruto.');

    setSaving(true);
    try {
      await registerSale({
        workspaceId, productId, status, grossCents, currency,
        feeCents, affiliateCents, buyerName: buyerName || undefined,
        buyerEmail: buyerEmail || undefined, coupon: coupon || undefined,
        saleDate: new Date(`${date}T12:00:00`).toISOString()
      });
      toast.success('Venta registrada');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo registrar la venta');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Registrar venta" description="El movimiento se publica en el libro financiero al aprobarse."
      size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={submit} loading={saving}>Guardar venta</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Producto" required className="sm:col-span-2">
          <Select value={productId} onChange={(e) => {
            const next = products.find((p) => p.id === e.target.value);
            setProductId(e.target.value);
            if (next) setCurrency(next.currency);
          }}>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Valor bruto" required hint="Precio pagado por el comprador.">
          <Input value={gross} onChange={(e) => setGross(e.target.value)} placeholder="97,00" inputMode="decimal" />
        </Field>
        <Field label="Moneda">
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {['USD', 'COP', 'EUR', 'MXN'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Comisión de plataforma">
          <Input value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0,00" inputMode="decimal" />
        </Field>
        <Field label="Comisión de afiliado">
          <Input value={affiliate} onChange={(e) => setAffiliate(e.target.value)} placeholder="0,00" inputMode="decimal" />
        </Field>
        <Field label="Estado">
          <Select value={status} onChange={(e) => setStatus(e.target.value as SaleStatus)}>
            <option value="approved">Aprobada</option>
            <option value="pending">Pendiente</option>
          </Select>
        </Field>
        <Field label="Fecha de venta">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Comprador">
          <Input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} placeholder="Nombre completo" />
        </Field>
        <Field label="Correo del comprador">
          <Input type="email" value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} placeholder="comprador@email.com" />
        </Field>
        <Field label="Cupón" className="sm:col-span-2">
          <Input value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="Opcional" />
        </Field>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
function ImportModal({
  workspaceId, products, onClose, onImported
}: { workspaceId: string; products: Product[]; onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);

  const mapped = useMemo(() => rows.map((row) => {
    const product = products.find((p) =>
      (row.producto && p.name.toLowerCase() === row.producto.toLowerCase()) ||
      (row.producto && p.hotmart_product_id === row.producto) ||
      (row.id_producto && p.hotmart_product_id === row.id_producto)
    );
    return { row, product };
  }), [rows, products]);

  const onFile = async (file: File) => {
    setFileName(file.name);
    const text = await file.text();
    const parsed = parseCsv(text);
    if (parsed.length === 0) {
      toast.error('El archivo no contiene filas legibles.');
      return;
    }
    setRows(parsed);
  };

  const runImport = async () => {
    setImporting(true);
    try {
      const STATUS: Record<string, string> = {
        aprobada: 'approved', aprobado: 'approved', completada: 'approved',
        pendiente: 'pending', reembolsada: 'refunded', reembolsado: 'refunded',
        'reembolso parcial': 'partially_refunded', 'reembolsada parcialmente': 'partially_refunded',
        contracargo: 'chargeback', cancelada: 'canceled', cancelado: 'canceled'
      };
      const payload = mapped.map(({ row, product }) => ({
        product_id: product?.id ?? '',
        gross_cents: parseAmountToCents(row.valor_bruto ?? row.valor ?? '0'),
        currency: (row.moneda || product?.currency || 'USD').toUpperCase(),
        fee_cents: parseAmountToCents(row.comision ?? '0'),
        affiliate_cents: parseAmountToCents(row.afiliado ?? '0'),
        status: STATUS[(row.estado || '').toLowerCase()] ?? (row.estado || 'approved').toLowerCase(),
        external_id: row.id_externo || row.transaccion || '',
        transaction_code: row.id_externo || row.transaccion || '',
        buyer_name: row.comprador || '',
        buyer_email: row.email || '',
        coupon: row.cupon || '',
        sale_date: row.fecha ? new Date(`${row.fecha}T12:00:00`).toISOString() : new Date().toISOString()
      }));
      const result = await importSales(workspaceId, payload);
      if (result.failed > 0) toast.error(`Importadas ${result.imported}; ${result.failed} con error.`);
      else toast.success(`${result.imported} ventas importadas`);
      onImported();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo importar');
    } finally {
      setImporting(false);
    }
  };

  const unmatched = mapped.filter((item) => !item.product).length;

  return (
    <Modal
      open onClose={onClose} title="Importar ventas CSV" size="xl"
      description="Columnas: fecha, producto, valor_bruto, moneda, comision, afiliado, estado, id_externo, comprador, email, cupon."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={runImport} loading={importing} disabled={rows.length === 0} icon={<Upload className="h-4 w-4" />}>
            Importar {rows.length > 0 ? `${mapped.length - unmatched} identificadas` : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
            onChange={(e) => { const file = e.target.files?.[0]; if (file) void onFile(file); }}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} icon={<FileUp className="h-4 w-4" />}>Elegir archivo</Button>
          <Button variant="ghost" size="sm" onClick={downloadCsvTemplate} icon={<Download className="h-3.5 w-3.5" />}>Descargar plantilla</Button>
          {fileName && <span className="text-xs text-ink-500">{fileName} · {rows.length} filas</span>}
        </div>

        {rows.length > 0 && (
          <>
            {unmatched > 0 && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {unmatched} fila(s) no coinciden con un producto. Se guardarán en la bandeja de revisión para asignarlas luego.
              </p>
            )}
            <Table>
              <thead className="bg-ink-50">
                <tr><Th>Fecha</Th><Th>Producto CSV</Th><Th>Producto detectado</Th><Th className="text-right">Bruto</Th><Th>Moneda</Th><Th>Estado</Th></tr>
              </thead>
              <tbody>
                {mapped.slice(0, 8).map(({ row, product }, index) => (
                  <tr key={index} className="table-row">
                    <Td className="text-xs">{row.fecha ?? '--'}</Td>
                    <Td className="text-xs">{row.producto ?? '--'}</Td>
                    <Td>{product ? <Badge tone="success">{product.name}</Badge> : <Badge tone="warning">revisar</Badge>}</Td>
                    <Td className="text-right tabular-nums">{row.valor_bruto ?? '0'}</Td>
                    <Td className="text-xs">{row.moneda ?? 'USD'}</Td>
                    <Td><StatusBadge status={(row.estado || 'approved').toLowerCase()} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {mapped.length > 8 && <p className="text-xs text-ink-400">y {mapped.length - 8} filas más…</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
function SyncModal({
  workspaceId, onClose, onSynced
}: { workspaceId: string; onClose: () => void; onSynced: () => void }) {
  const toast = useToast();
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(todayISO());
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ seen: number; imported: number; failed: number } | null>(null);

  const run = async () => {
    setLoading(true);
    try {
      const data = await runHotmartSync(workspaceId, from, to);
      setResult(data);
      toast.success(`Sincronización completa: ${data.imported} ventas`);
      if (data.failed === 0) onSynced();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falló la sincronización');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Sincronizar con Hotmart"
      description="Recupera las transacciones del periodo. No duplica ventas ya importadas."
      footer={<><Button variant="ghost" onClick={onClose}>Cerrar</Button><Button onClick={run} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>Sincronizar</Button></>}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Desde"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Hasta"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {result && (
          <div className="rounded-lg bg-emerald-50 px-3 py-3 text-xs text-emerald-800">
            Revisadas {result.seen} · Importadas {result.imported} · Con error {result.failed}
          </div>
        )}
        <p className="text-xs leading-relaxed text-ink-500">
          Requiere las credenciales de API de Hotmart configuradas en la función <code className="kbd">hotmart-sync</code>.
          Si aún no están, usa la importación CSV o registra las ventas manualmente.
        </p>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
function FundingModal({
  sale, onClose, onSaved
}: { sale: Sale; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<'pending' | 'settled' | 'withdrawn' | 'banked'>(sale.hotmart_funding_status);
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await updateSaleFunding(sale.id, status, new Date(`${date}T12:00:00`).toISOString());
      toast.success('Hito de fondos actualizado');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo actualizar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Hito de fondos Hotmart"
      description="Distingue venta aprobada, liquidada por Hotmart, retirada y recibida en banco."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Guardar</Button></>}
    >
      <div className="space-y-3">
        <div className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">
          <p><strong>Venta:</strong> {sale.transaction_code ?? sale.external_id ?? sale.id.slice(0, 8)}</p>
          <p><strong>Valor:</strong> {formatMoney(sale.gross_cents, sale.currency)}</p>
        </div>
        <Field label="Estado de los fondos">
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="pending">Pendiente en Hotmart</option>
            <option value="settled">Liquidada por Hotmart</option>
            <option value="withdrawn">Retirada</option>
            <option value="banked">Recibida en banco</option>
          </Select>
        </Field>
        <Field label="Fecha del hito">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
function ReassignModal({
  sale, products, onClose, onSaved
}: { sale: Sale; products: Product[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await reassignSale(sale.id, productId);
      toast.success('Venta clasificada');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo clasificar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Clasificar venta"
      description={sale.review_reason ?? 'Selecciona el producto al que pertenece esta venta.'}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Asignar producto</Button></>}
    >
      <div className="space-y-3">
        <div className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">
          <p><strong>Comprador:</strong> {sale.buyer_name ?? '--'}</p>
          <p><strong>Valor:</strong> {formatMoney(sale.gross_cents, sale.currency)}</p>
          <p><strong>Referencia:</strong> {sale.transaction_code ?? sale.external_id ?? '--'}</p>
        </div>
        <Field label="Producto" required>
          <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        {!products.some((p) => p.id === productId && p.partnership_id) && (
          <p className="text-xs text-amber-700">Este producto no tiene asociación; la venta seguirá sin creador asignado.</p>
        )}
      </div>
    </Modal>
  );
}
