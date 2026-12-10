import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Download, Plus, RefreshCw } from 'lucide-react';
import {
  Badge, Button, Card, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader,
  Select, Table, Td, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { deleteFxRate, fetchFxRates, fetchFxStatus, saveFxRate, syncTrm } from '@/lib/api';
import { makeRateLookup } from '@/lib/fx';
import { formatDate, formatMoney, parseAmountToCents, todayISO } from '@/lib/format';
import type { FxRate } from '@/types/models';

export function CurrencyPage() {
  const { workspaceId, canWrite } = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const rates = useQuery({ queryKey: ['fx', workspaceId], queryFn: () => fetchFxRates(workspaceId) });
  const status = useQuery({ queryKey: ['fx-status', workspaceId], queryFn: () => fetchFxStatus(workspaceId) });

  const updateTrm = async () => {
    setSyncing(true);
    try {
      const result = await syncTrm(workspaceId);
      toast.success(
        result.source === 'trm'
          ? `TRM oficial ${result.rate.toLocaleString('es-CO')} COP por USD · ${result.rates.length} tasas actualizadas`
          : `Tasa de mercado ${result.rate.toLocaleString('es-CO')} COP por USD · ${result.rates.length} tasas actualizadas`
      );
      if (result.warnings?.length) toast.info(result.warnings[0]);
      void queryClient.invalidateQueries({ queryKey: ['fx'] });
      void queryClient.invalidateQueries({ queryKey: ['fx-status'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo obtener la TRM');
    } finally {
      setSyncing(false);
    }
  };

  if (rates.isLoading) return <LoadingBlock label="Cargando tasas…" />;
  if (rates.error) return <ErrorBlock message={(rates.error as Error).message} onRetry={() => { void rates.refetch(); }} />;

  return (
    <div>
      <PageHeader
        title="Divisas"
        description="Cada operación guarda la tasa con la que se convirtió. Cambiar una tasa no altera el histórico."
        actions={canWrite && (
          <>
            <Button size="sm" variant="outline" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={syncing} onClick={updateTrm}>
              Actualizar ahora
            </Button>
            <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setModalOpen(true)}>Nueva tasa</Button>
          </>
        )}
      />

      <div className={`mb-3 flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-[11px] ${
        (status.data ?? []).some((item) => item.age_days > 7)
          ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'border-ink-200 bg-surface text-ink-500'
      }`}>
        <RefreshCw className="h-3.5 w-3.5" />
        <span>
          Actualización automática activa cada 15 minutos. La TRM oficial se consulta por vigencia diaria.
          {(status.data ?? []).length > 0 && ` Última vigencia registrada: ${formatDate(status.data![0].effective_date)} (${status.data![0].source}).`}
        </span>
        {(status.data ?? []).some((item) => item.age_days > 7) && <span className="font-medium">Hay tasas con más de 7 días de antigüedad.</span>}
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr]">
        <Card title="Tasas registradas" bodyClassName="p-0">
          {(rates.data ?? []).length === 0 ? (
            <EmptyState
              icon={<ArrowRightLeft className="h-5 w-5" />}
              title="Sin tasas de cambio"
              description="Si operas en USD y tu moneda base es COP, carga la TRM antes de registrar movimientos."
              action={canWrite && <Button size="sm" onClick={updateTrm} loading={syncing}>Actualizar TRM</Button>}
            />
          ) : (
            <Table>
              <thead className="bg-ink-50/70"><tr><Th>Fecha</Th><Th>Par</Th><Th className="text-right">Tasa</Th><Th>Fuente</Th><Th /></tr></thead>
              <tbody>
                {(rates.data ?? []).map((rate) => (
                  <tr key={rate.id} className="table-row">
                    <Td className="text-xs">{formatDate(rate.effective_date)}</Td>
                    <Td className="font-mono text-xs">{rate.base_currency} → {rate.quote_currency}</Td>
                    <Td className="text-right font-medium tabular-nums">{rate.rate.toLocaleString('es-CO', { maximumFractionDigits: 6 })}</Td>
                    <Td><Badge tone={rate.source === 'trm' ? 'brand' : rate.source === 'market' ? 'info' : rate.source === 'bank' ? 'info' : 'neutral'}>{rate.source}</Badge></Td>
                    <Td className="text-right">
                      {canWrite && (
                        <button
                          className="text-[11px] text-ink-400 hover:text-red-600"
                          onClick={async () => {
                            await deleteFxRate(rate.id);
                            void queryClient.invalidateQueries({ queryKey: ['fx'] });
                          }}
                        >
                          Eliminar
                        </button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <div className="space-y-3">
          <Converter rates={rates.data ?? []} />
          <Card title="Política de tasas">
            <ul className="space-y-2 text-xs leading-relaxed text-ink-600">
              <li><strong className="text-ink-800">Referencia:</strong> TRM oficial para consolidar reportes.</li>
              <li><strong className="text-ink-800">Transacción:</strong> tasa aplicada al registrar una venta o gasto.</li>
              <li><strong className="text-ink-800">Liquidación:</strong> tasa usada al cerrar un periodo.</li>
              <li><strong className="text-ink-800">Retiro:</strong> tasa real del banco al recibir el dinero.</li>
            </ul>
            <p className="mt-3 rounded-lg bg-brand-50 p-3 text-[11px] text-brand-800">
              Las ganancias o pérdidas cambiarias se calculan comparando la tasa de salida con la de entrada; nunca se reescribe el histórico.
            </p>
          </Card>
        </div>
      </div>

      {modalOpen && (
        <RateModal
          workspaceId={workspaceId}
          onClose={() => setModalOpen(false)}
          onSaved={() => { setModalOpen(false); void queryClient.invalidateQueries({ queryKey: ['fx'] }); void queryClient.invalidateQueries({ queryKey: ['dashboard'] }); }}
        />
      )}
    </div>
  );
}

function Converter({ rates }: { rates: FxRate[] }) {
  const currencies = useMemo(() => Array.from(new Set(rates.flatMap((rate) => [rate.base_currency, rate.quote_currency]))).sort(), [rates]);
  const [amount, setAmount] = useState('100');
  const [from, setFrom] = useState(currencies.includes('USD') ? 'USD' : currencies[0] ?? 'USD');
  const [to, setTo] = useState(currencies.includes('COP') ? 'COP' : currencies[1] ?? 'COP');

  const latest = useMemo(() => {
    const lookup = makeRateLookup(rates.map((rate) => ({
      ...rate,
      age_days: Math.max(0, Math.floor((Date.now() - new Date(rate.effective_date).getTime()) / 86400000))
    })));
    return lookup(from, to);
  }, [rates, from, to]);

  const cents = parseAmountToCents(amount);
  const result = latest ? Math.round(cents * latest) : 0;

  return (
    <Card title="Conversor" description="Usa la tasa más reciente registrada">
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <Field label="Monto"><Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></Field>
        <span className="pb-2 text-xs text-ink-400">de</span>
        <Field label="Moneda">
          <Select value={from} onChange={(e) => setFrom(e.target.value)}>
            {(currencies.length ? currencies : ['USD', 'COP']).map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
      </div>
      <div className="my-3 flex items-center justify-center text-ink-300"><Download className="h-4 w-4 rotate-[-90deg]" /></div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <Field label="Resultado"><Input value={latest ? formatMoney(result, to) : 'Sin tasa'} disabled /></Field>
        <span className="pb-2 text-xs text-ink-400">a</span>
        <Field label="Moneda">
          <Select value={to} onChange={(e) => setTo(e.target.value)}>
            {(currencies.length ? currencies : ['USD', 'COP']).map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
      </div>
      <p className="mt-2 text-[11px] text-ink-400">
        {latest ? `1 ${from} = ${latest.toLocaleString('es-CO', { maximumFractionDigits: 6 })} ${to}` : 'No hay un par registrado para esta combinación.'}
      </p>
    </Card>
  );
}

function RateModal({ workspaceId, onClose, onSaved }: { workspaceId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [base, setBase] = useState('USD');
  const [quote, setQuote] = useState('COP');
  const [rate, setRate] = useState('');
  const [source, setSource] = useState<'trm' | 'bank' | 'manual' | 'hotmart'>('manual');
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const value = Number(rate.replace(',', '.'));
    if (!value || value <= 0) return toast.error('La tasa debe ser mayor que cero.');
    if (base === quote) return toast.error('Las monedas deben ser distintas.');
    setSaving(true);
    try {
      await saveFxRate({ workspaceId, baseCurrency: base, quoteCurrency: quote, rate: value, source, effectiveDate: date });
      toast.success('Tasa guardada');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title="Nueva tasa de cambio"
      description="La tasa aplica desde la fecha indicada y no modifica operaciones anteriores."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Guardar</Button></>}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Desde">
          <Select value={base} onChange={(e) => setBase(e.target.value)}>
            {['USD', 'COP', 'EUR', 'MXN'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Hacia">
          <Select value={quote} onChange={(e) => setQuote(e.target.value)}>
            {['USD', 'COP', 'EUR', 'MXN'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Tasa" required hint={`1 ${base} = ? ${quote}`} className="col-span-2">
          <Input value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Ej. 4100,50" inputMode="decimal" />
        </Field>
        <Field label="Fuente">
          <Select value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
            <option value="manual">Manual</option>
            <option value="trm">TRM oficial</option>
            <option value="bank">Tasa bancaria</option>
            <option value="hotmart">Hotmart</option>
          </Select>
        </Field>
        <Field label="Vigente desde">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
