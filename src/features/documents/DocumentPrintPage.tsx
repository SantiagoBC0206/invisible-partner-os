import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button, ErrorBlock, LoadingBlock } from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { fetchDocument, fetchWorkspace } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import type { DocumentKind } from '@/types/models';

const KIND_LABEL: Record<DocumentKind, string> = {
  invoice: 'FACTURA', quote: 'COTIZACIÓN', receipt: 'RECIBO',
  settlement_receipt: 'COMPROBANTE DE LIQUIDACIÓN', contract: 'CONTRATO', other: 'DOCUMENTO'
};

export function DocumentPrintPage() {
  const { id } = useParams<{ id: string }>();
  const { workspaceId } = useWorkspace();
  const document = useQuery({ queryKey: ['document', id], queryFn: () => fetchDocument(id!), enabled: Boolean(id) });
  const workspace = useQuery({ queryKey: ['workspace', workspaceId], queryFn: () => fetchWorkspace(workspaceId) });

  if (document.isLoading || workspace.isLoading) return <LoadingBlock />;
  if (document.error || !document.data) return <ErrorBlock message={(document.error as Error)?.message ?? 'Documento no encontrado'} />;

  const doc = document.data;
  const business = workspace.data;

  return (
    <div>
      <div className="no-print mb-4 flex items-center justify-between">
        <Link to="/documentos" className="inline-flex items-center gap-1 text-xs text-ink-500 hover:text-ink-800">
          <ArrowLeft className="h-3.5 w-3.5" /> Volver a documentos
        </Link>
        <Button size="sm" icon={<Printer className="h-3.5 w-3.5" />} onClick={() => window.print()}>Imprimir / Guardar PDF</Button>
      </div>

      <article className="print-sheet mx-auto max-w-[800px] rounded-xl border border-ink-200 bg-white p-10 shadow-card">
        <header className="flex items-start justify-between gap-8 border-b-2 border-ink-950 pb-6">
          <div className="flex items-start gap-4">
            {business?.logo_url && (
              <img src={business.logo_url} alt="" className="h-14 w-14 rounded-xl object-contain" />
            )}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: business?.brand_color ?? '#047857' }}>Invisible Partner OS</p>
              <h1 className="mt-1 text-2xl font-semibold text-ink-950">{business?.legal_name || business?.name}</h1>
              {business?.tax_id && <p className="mt-1 text-xs text-ink-500">NIT: {business.tax_id}</p>}
              <p className="text-xs text-ink-500">{business?.name}</p>
              {(business?.country || business?.timezone) && (
                <p className="text-[10px] text-ink-400">{[business?.country, business?.timezone].filter(Boolean).join(' · ')}</p>
              )}
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-ink-400">{KIND_LABEL[doc.kind]}</p>
            <p className="mt-1 font-mono text-sm font-semibold text-ink-900">{doc.number}</p>
            <p className="mt-2 text-xs text-ink-500">Emisión: {formatDate(doc.issue_date)}</p>
            {doc.due_date && <p className="text-xs text-ink-500">Vence: {formatDate(doc.due_date)}</p>}
          </div>
        </header>

        <section className="mt-6 grid grid-cols-2 gap-8">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-ink-400">Para</p>
            <p className="mt-1 text-sm font-medium text-ink-900">{doc.counterparty_name ?? '—'}</p>
            {doc.counterparty_tax_id && <p className="text-xs text-ink-500">{doc.counterparty_tax_id}</p>}
          </div>
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-ink-400">Moneda</p>
            <p className="mt-1 text-sm font-medium text-ink-900">{doc.currency}</p>
            <p className="text-xs text-ink-500">Estado: {doc.status}</p>
          </div>
        </section>

        <table className="mt-8 w-full text-left text-sm">
          <thead>
            <tr className="border-b border-ink-300">
              <th className="py-2 text-[10px] font-semibold uppercase tracking-wider text-ink-500">Descripción</th>
              <th className="py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-500">Cant.</th>
              <th className="py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-500">Unitario</th>
              <th className="py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-500">Total</th>
            </tr>
          </thead>
          <tbody>
            {(doc.line_items ?? []).map((item, index) => (
              <tr key={index} className="border-b border-ink-100">
                <td className="py-2.5 text-ink-800">{item.description}</td>
                <td className="py-2.5 text-right tabular-nums text-ink-600">{item.quantity}</td>
                <td className="py-2.5 text-right tabular-nums text-ink-600">{formatMoney(item.unit_cents, doc.currency)}</td>
                <td className="py-2.5 text-right tabular-nums text-ink-900">{formatMoney(item.total_cents, doc.currency)}</td>
              </tr>
            ))}
            {(doc.line_items ?? []).length === 0 && (
              <tr><td colSpan={4} className="py-4 text-xs text-ink-400">Sin conceptos registrados.</td></tr>
            )}
          </tbody>
        </table>

        <div className="mt-5 ml-auto max-w-xs space-y-1.5">
          <div className="flex justify-between text-xs text-ink-500"><span>Subtotal</span><span className="tabular-nums">{formatMoney(doc.subtotal_cents, doc.currency)}</span></div>
          <div className="flex justify-between text-xs text-ink-500"><span>Impuesto</span><span className="tabular-nums">{formatMoney(doc.tax_cents, doc.currency)}</span></div>
          <div className="flex justify-between border-t border-ink-950 pt-2 text-base font-semibold text-ink-950">
            <span>Total</span><span className="tabular-nums">{formatMoney(doc.total_cents, doc.currency)}</span>
          </div>
        </div>

        {doc.notes && (
          <section className="mt-8 border-t border-ink-100 pt-4">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-ink-400">Notas</p>
            <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-ink-600">{doc.notes}</p>
          </section>
        )}

        <footer className="mt-10 flex items-center justify-between border-t border-ink-100 pt-4 text-[10px] text-ink-400">
          <span>Documento interno generado por Invisible Partner OS · Sistema Operativo de Socio Invisible.</span>
          <span>No constituye factura electrónica DIAN.</span>
        </footer>
      </article>
    </div>
  );
}
