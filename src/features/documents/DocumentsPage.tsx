import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus, Printer, Trash2 } from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader,
  Select, StatusBadge, Table, Td, Textarea, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { fetchDocuments, safeDelete, saveDocument } from '@/lib/api';
import { formatDate, formatMoney, parseAmountToCents, todayISO } from '@/lib/format';
import type { DocumentItem, DocumentKind } from '@/types/models';

const KIND_LABEL: Record<DocumentKind, string> = {
  invoice: 'Factura', quote: 'Cotización', receipt: 'Recibo',
  settlement_receipt: 'Comprobante de liquidación', contract: 'Contrato', other: 'Otro'
};

export function DocumentsPage() {
  const { workspaceId, canWrite } = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [kind, setKind] = useState<'all' | DocumentKind>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; number: string } | null>(null);
  const [deleteReason, setDeleteReason] = useState('Documento creado por error');
  const [deleting, setDeleting] = useState(false);

  const documents = useQuery({ queryKey: ['documents', workspaceId], queryFn: () => fetchDocuments(workspaceId) });

  const filtered = useMemo(() => {
    const list = documents.data ?? [];
    return kind === 'all' ? list : list.filter((doc) => doc.kind === kind);
  }, [documents.data, kind]);

  if (documents.isLoading) return <LoadingBlock label="Cargando documentos…" />;
  if (documents.error) return <ErrorBlock message={(documents.error as Error).message} onRetry={() => { void documents.refetch(); }} />;

  return (
    <div>
      <PageHeader
        title="Documentos"
        description="Facturas internas, comprobantes y contratos vinculados a operaciones. No reemplazan la facturación electrónica DIAN."
        actions={canWrite && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setModalOpen(true)}>Nuevo documento</Button>}
      />

      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
          <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="h-8 w-52 text-xs">
            <option value="all">Todos los tipos</option>
            {(Object.keys(KIND_LABEL) as DocumentKind[]).map((value) => <option key={value} value={value}>{KIND_LABEL[value]}</option>)}
          </Select>
          <span className="ml-auto text-xs text-ink-400">{filtered.length} documentos</span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState icon={<FileText className="h-5 w-5" />} title="Sin documentos" description="Crea una factura interna o un comprobante de pago." />
        ) : (
          <Table>
            <thead className="bg-ink-50/70">
              <tr><Th>Número</Th><Th>Tipo</Th><Th>Contraparte</Th><Th>Emisión</Th><Th className="text-right">Total</Th><Th>Estado</Th><Th /></tr>
            </thead>
            <tbody>
              {filtered.map((doc) => (
                <tr key={doc.id} className="table-row">
                  <Td className="font-mono text-xs font-medium text-ink-800">{doc.number}</Td>
                  <Td><Badge tone="neutral">{KIND_LABEL[doc.kind]}</Badge></Td>
                  <Td className="text-xs">{doc.counterparty_name ?? '—'}</Td>
                  <Td className="text-xs text-ink-500">{formatDate(doc.issue_date)}</Td>
                  <Td className="text-right font-medium tabular-nums">{formatMoney(doc.total_cents, doc.currency)}</Td>
                  <Td><StatusBadge status={doc.status} /></Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Link to={`/documentos/${doc.id}/imprimir`} className="rounded p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Imprimir / PDF">
                        <Printer className="h-3.5 w-3.5" />
                      </Link>
                      {canWrite && doc.status !== 'paid' && (
                        <button
                          className="rounded px-1.5 text-[11px] text-emerald-700 hover:bg-emerald-50"
                          onClick={async () => {
                            await saveDocument(workspaceId, { status: 'paid' }, doc.id);
                            void queryClient.invalidateQueries({ queryKey: ['documents'] });
                          }}
                        >
                          Marcar pagado
                        </button>
                      )}
                      {canWrite && (
                        <button onClick={() => setDeleteTarget({ id: doc.id, number: doc.number ?? 'Documento' })} className="rounded p-1.5 text-ink-300 hover:bg-red-50 hover:text-red-600" title="Anular o eliminar documento">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {modalOpen && (
        <DocumentModal
          workspaceId={workspaceId}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false);
            void queryClient.invalidateQueries({ queryKey: ['documents'] });
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Anular o eliminar documento"
        message={(
          <div className="mt-2 space-y-2">
            <p>{deleteTarget?.number}. Si es un borrador, se elimina. Si ya fue emitido, se anula y se conserva en el historial.</p>
            <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Motivo" />
          </div>
        )}
        confirmLabel="Anular / eliminar"
        loading={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            const result = await safeDelete(workspaceId, 'document', deleteTarget.id, deleteReason);
            toast.success(result.message);
            setDeleteTarget(null);
            void queryClient.invalidateQueries({ queryKey: ['documents'] });
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo anular');
          } finally { setDeleting(false); }
        }}
      />
    </div>
  );
}

function DocumentModal({ workspaceId, onClose, onSaved }: { workspaceId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<DocumentKind>('invoice');
  const [counterparty, setCounterparty] = useState('');
  const [taxId, setTaxId] = useState('');
  const [issueDate, setIssueDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState('');
  const [currency, setCurrency] = useState('COP');
  const [taxPct, setTaxPct] = useState('0');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<{ description: string; quantity: string; unit: string }[]>([
    { description: '', quantity: '1', unit: '' }
  ]);
  const [saving, setSaving] = useState(false);

  const computed: DocumentItem[] = items
    .filter((item) => item.description.trim())
    .map((item) => {
      const quantity = Number(item.quantity) || 1;
      const unit = parseAmountToCents(item.unit);
      return { description: item.description.trim(), quantity, unit_cents: unit, total_cents: Math.round(unit * quantity) };
    });
  const subtotal = computed.reduce((sum, item) => sum + item.total_cents, 0);
  const tax = Math.round(subtotal * (Number(taxPct) || 0) / 100);
  const total = subtotal + tax;

  const save = async () => {
    if (!counterparty.trim()) return toast.error('Escribe la contraparte.');
    if (computed.length === 0) return toast.error('Agrega al menos un concepto.');
    setSaving(true);
    try {
      await saveDocument(workspaceId, {
        kind,
        counterparty_name: counterparty.trim(),
        counterparty_tax_id: taxId || null,
        issue_date: issueDate,
        due_date: dueDate || null,
        status: 'issued',
        currency,
        subtotal_cents: subtotal,
        tax_cents: tax,
        total_cents: total,
        notes: notes || null,
        line_items: computed
      });
      toast.success('Documento creado');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Nuevo documento" size="xl"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Crear documento</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Tipo">
          <Select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
            {(Object.keys(KIND_LABEL) as DocumentKind[]).map((value) => <option key={value} value={value}>{KIND_LABEL[value]}</option>)}
          </Select>
        </Field>
        <Field label="Contraparte" required className="sm:col-span-2">
          <Input value={counterparty} onChange={(e) => setCounterparty(e.target.value)} placeholder="Cliente o proveedor" />
        </Field>
        <Field label="NIT / Documento">
          <Input value={taxId} onChange={(e) => setTaxId(e.target.value)} />
        </Field>
        <Field label="Emisión">
          <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
        <Field label="Vencimiento">
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        <Field label="Moneda">
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {['COP', 'USD', 'EUR', 'MXN'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Impuesto %">
          <Input value={taxPct} onChange={(e) => setTaxPct(e.target.value)} inputMode="decimal" />
        </Field>
      </div>

      <div className="mt-5 rounded-xl border border-ink-200">
        <div className="flex items-center justify-between border-b border-ink-100 px-3 py-2">
          <p className="text-xs font-semibold text-ink-700">Conceptos</p>
          <Button size="sm" variant="ghost" icon={<Plus className="h-3 w-3" />} onClick={() => setItems((prev) => [...prev, { description: '', quantity: '1', unit: '' }])}>
            Agregar
          </Button>
        </div>
        <div className="space-y-2 p-3">
          {items.map((item, index) => (
            <div key={index} className="grid grid-cols-[1fr_70px_110px_28px] items-center gap-2">
              <Input
                value={item.description} placeholder="Descripción"
                onChange={(e) => setItems((prev) => prev.map((it, i) => i === index ? { ...it, description: e.target.value } : it))}
              />
              <Input
                value={item.quantity} inputMode="decimal" placeholder="Cant."
                onChange={(e) => setItems((prev) => prev.map((it, i) => i === index ? { ...it, quantity: e.target.value } : it))}
              />
              <Input
                value={item.unit} inputMode="decimal" placeholder="Valor unit."
                onChange={(e) => setItems((prev) => prev.map((it, i) => i === index ? { ...it, unit: e.target.value } : it))}
              />
              <button
                className="rounded p-1 text-ink-300 hover:bg-red-50 hover:text-red-600"
                onClick={() => setItems((prev) => prev.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Notas">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observaciones del documento" />
        </Field>
        <div className="space-y-1.5 rounded-xl bg-ink-50 p-4 text-sm">
          <Row label="Subtotal" value={formatMoney(subtotal, currency)} />
          <Row label={`Impuesto ${Number(taxPct) || 0}%`} value={formatMoney(tax, currency)} />
          <div className="flex justify-between border-t border-ink-200 pt-2 font-semibold text-ink-950">
            <span>Total</span><span className="tabular-nums">{formatMoney(total, currency)}</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between text-xs text-ink-500"><span>{label}</span><span className="tabular-nums text-ink-800">{value}</span></div>;
}
