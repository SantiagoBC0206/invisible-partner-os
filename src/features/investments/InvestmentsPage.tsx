import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight, ArrowUpRight, BadgeDollarSign, CircleDollarSign, Coins, LineChart,
  Pencil, Plus, RefreshCw, TrendingDown, TrendingUp, Wallet
} from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal,
  PageHeader, Select, Stat, Table, Tabs, Td, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  fetchAccounts, fetchPortfolioAssets, fetchPortfolioPositions, fetchPortfolios,
  fetchPortfolioTransactions, fetchFxStatus, fetchWorkspace, registerPortfolioTransaction, savePortfolio, savePortfolioAsset,
  updatePortfolioPrice, voidPortfolioTransaction
} from '@/lib/api';
import { formatDateTime, formatMoney, formatNumber, parseAmountToCents, todayISO } from '@/lib/format';
import type {
  AccountBalance, Portfolio, PortfolioAsset, PortfolioPosition, PortfolioTransaction,
  PortfolioTransactionKind
} from '@/types/models';
import { cn } from '@/lib/utils';

type Tab = 'positions' | 'transactions';

export function InvestmentsPage() {
  const { workspaceId, canWrite } = useWorkspace();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('positions');
  const [portfolioModal, setPortfolioModal] = useState(false);
  const [assetModal, setAssetModal] = useState(false);
  const [transactionModal, setTransactionModal] = useState(false);
  const [priceTarget, setPriceTarget] = useState<PortfolioAsset | null>(null);
  const [voidTarget, setVoidTarget] = useState<PortfolioTransaction | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [voidReason, setVoidReason] = useState('Operación registrada por error');

  const portfolios = useQuery({ queryKey: ['portfolios', workspaceId], queryFn: () => fetchPortfolios(workspaceId) });
  const assets = useQuery({ queryKey: ['portfolio-assets', workspaceId], queryFn: () => fetchPortfolioAssets(workspaceId) });
  const positions = useQuery({ queryKey: ['portfolio-positions', workspaceId], queryFn: () => fetchPortfolioPositions(workspaceId) });
  const transactions = useQuery({ queryKey: ['portfolio-transactions', workspaceId], queryFn: () => fetchPortfolioTransactions(workspaceId) });
  const accounts = useQuery({ queryKey: ['accounts', workspaceId], queryFn: () => fetchAccounts(workspaceId) });
  const workspace = useQuery({ queryKey: ['workspace', workspaceId], queryFn: () => fetchWorkspace(workspaceId) });
  const fxStatus = useQuery({ queryKey: ['fx-status', workspaceId], queryFn: () => fetchFxStatus(workspaceId) });

  const invalidate = () => {
    ['portfolios', 'portfolio-assets', 'portfolio-positions', 'portfolio-transactions', 'accounts', 'dashboard']
      .forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
  };

  const currency = workspace.data?.base_currency ?? portfolios.data?.[0]?.currency ?? 'USD';
  const rateFor = useMemo(() => (from: string, to: string) => {
    if (from === to) return 1;
    const rates = fxStatus.data ?? [];
    const direct = rates.find((item) => item.base_currency === from && item.quote_currency === to);
    if (direct) return direct.rate;
    const inverse = rates.find((item) => item.base_currency === to && item.quote_currency === from);
    if (inverse) return 1 / inverse.rate;
    const fromUsd = rates.find((item) => item.base_currency === from && item.quote_currency === 'USD')?.rate
      ?? (rates.find((item) => item.base_currency === 'USD' && item.quote_currency === from)
        ? 1 / rates.find((item) => item.base_currency === 'USD' && item.quote_currency === from)!.rate : null);
    const toUsd = rates.find((item) => item.base_currency === to && item.quote_currency === 'USD')?.rate
      ?? (rates.find((item) => item.base_currency === 'USD' && item.quote_currency === to)
        ? 1 / rates.find((item) => item.base_currency === 'USD' && item.quote_currency === to)!.rate : null);
    return fromUsd && toUsd ? toUsd / fromUsd : null;
  }, [fxStatus.data]);

  const totals = useMemo(() => {
    const list = positions.data ?? [];
    return list.reduce((acc, item) => {
      const rate = rateFor(item.currency, currency) ?? 1;
      return {
        invested: acc.invested + Math.round(item.invested_cents * rate),
        market: acc.market + Math.round(item.market_value_cents * rate),
        unrealized: acc.unrealized + Math.round(item.unrealized_cents * rate),
        realized: acc.realized + Math.round(item.realized_cents * rate)
      };
    }, { invested: 0, market: 0, unrealized: 0, realized: 0 });
  }, [positions.data, currency, rateFor]);

  const activePositions = (positions.data ?? []).filter((position) => Number(position.quantity) > 0);

  if (portfolios.isLoading) return <LoadingBlock label="Cargando cartera…" />;
  if (portfolios.error) return <ErrorBlock message={(portfolios.error as Error).message} onRetry={() => { void portfolios.refetch(); }} />;

  return (
    <div>
      <PageHeader
        title="Cartera de inversiones"
        description="Acciones y otros activos registrados manualmente. La valoración es informativa: no es una cotización en tiempo real."
        actions={canWrite && (
          <>
            <Button size="sm" variant="outline" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setPortfolioModal(true)}>
              Nueva cartera
            </Button>
            <Button size="sm" variant="outline" icon={<Coins className="h-3.5 w-3.5" />} onClick={() => setAssetModal(true)} disabled={!portfolios.data?.length}>
              Nuevo activo
            </Button>
            <Button size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setTransactionModal(true)} disabled={!portfolios.data?.length}>
              Registrar operación
            </Button>
          </>
        )}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Capital invertido" value={formatMoney(totals.invested, currency)} hint="Costo de las posiciones abiertas" icon={<Wallet className="h-4 w-4" />} tone="info" />
        <Stat label="Valor actual" value={formatMoney(totals.market, currency)} hint="Última valoración manual" icon={<LineChart className="h-4 w-4" />} tone="brand" />
        <Stat
          label="Ganancia / pérdida no realizada"
          value={formatMoney(totals.unrealized, currency)}
          hint={totals.invested > 0 ? `${formatNumber((totals.unrealized / totals.invested) * 100, 1)}% sobre costo` : 'Sin posiciones abiertas'}
          icon={totals.unrealized >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
          tone={totals.unrealized >= 0 ? 'success' : 'danger'}
        />
        <Stat label="Ganancia realizada" value={formatMoney(totals.realized, currency)} hint="Ventas y dividendos" icon={<BadgeDollarSign className="h-4 w-4" />} tone={totals.realized >= 0 ? 'success' : 'danger'} />
      </div>

      {(portfolios.data ?? []).length === 0 ? (
        <Card className="mt-4">
          <EmptyState
            icon={<LineChart className="h-5 w-5" />}
            title="Aún no tienes una cartera"
            description="Crea una cartera, agrega activos como NVIDIA o Apple y registra compras, ventas y dividendos. No se conecta a ningún broker."
            action={canWrite && <Button onClick={() => setPortfolioModal(true)}>Crear cartera</Button>}
          />
        </Card>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(portfolios.data ?? []).map((portfolio) => {
            const list = (positions.data ?? []).filter((position) => position.portfolio_id === portfolio.id);
            const invested = list.reduce((sum, item) => sum + item.invested_cents, 0);
            const market = list.reduce((sum, item) => sum + item.market_value_cents, 0);
            const pnl = market - invested;
            return (
              <div key={portfolio.id} className="card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink-900">{portfolio.name}</p>
                    <p className="mt-0.5 text-[11px] text-ink-400">{portfolio.broker || 'Sin broker'} · {portfolio.currency}</p>
                  </div>
                  <Badge tone={pnl >= 0 ? 'success' : 'danger'}>{formatMoney(pnl, portfolio.currency)}</Badge>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-ink-400">Invertido</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-ink-800">{formatMoney(invested, portfolio.currency)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-ink-400">Valor actual</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-ink-800">{formatMoney(market, portfolio.currency)}</p>
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-ink-400">{list.filter((item) => Number(item.quantity) > 0).length} posiciones abiertas</p>
              </div>
            );
          })}
        </div>
      )}

      <Card className="mt-4" bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'positions', label: 'Posiciones', count: activePositions.length },
              { value: 'transactions', label: 'Operaciones', count: transactions.data?.length }
            ]}
          />
          <p className="ml-auto flex items-center gap-1 text-[11px] text-ink-400">
            <RefreshCw className="h-3 w-3" /> Valoración manual
          </p>
        </div>

        {tab === 'positions' && (
          activePositions.length === 0 ? (
            <EmptyState icon={<Coins className="h-5 w-5" />} title="Sin posiciones abiertas" description="Registra una compra para empezar a medir el rendimiento." />
          ) : (
            <Table>
              <thead className="bg-ink-50/70">
                <tr>
                  <Th>Activo</Th><Th>Cartera</Th><Th className="text-right">Cantidad</Th>
                  <Th className="text-right">Costo promedio</Th><Th className="text-right">Precio actual</Th>
                  <Th className="text-right">Valor actual</Th><Th className="text-right">G/P no realizada</Th>
                  <Th>Última valoración</Th><Th />
                </tr>
              </thead>
              <tbody>
                {activePositions.map((position) => {
                  const asset = (assets.data ?? []).find((item) => item.id === position.asset_id);
                  const pnlPct = position.invested_cents > 0 ? (position.unrealized_cents / position.invested_cents) * 100 : 0;
                  return (
                    <tr key={position.asset_id} className="table-row">
                      <Td>
                        <p className="font-semibold text-ink-800">{position.symbol}</p>
                        <p className="text-[11px] text-ink-400">{position.name}{position.exchange ? ` · ${position.exchange}` : ''}</p>
                      </Td>
                      <Td className="text-xs">{position.portfolio_name}</Td>
                      <Td className="text-right tabular-nums">{formatNumber(Number(position.quantity), 4)}</Td>
                      <Td className="text-right tabular-nums">{formatMoney(position.average_cost_cents, position.currency)}</Td>
                      <Td className="text-right tabular-nums">{formatMoney(position.current_price_cents, position.currency)}</Td>
                      <Td className="text-right font-medium tabular-nums">{formatMoney(position.market_value_cents, position.currency)}</Td>
                      <Td className={cn('text-right font-medium tabular-nums', position.unrealized_cents >= 0 ? 'text-emerald-700' : 'text-red-600')}>
                        <span className="flex items-center justify-end gap-1">
                          {position.unrealized_cents >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                          {formatMoney(position.unrealized_cents, position.currency)}
                        </span>
                        <span className="text-[10px] font-normal text-ink-400">{position.invested_cents > 0 ? `${pnlPct.toFixed(1)}%` : '—'}</span>
                      </Td>
                      <Td className="text-xs text-ink-400">
                        {position.price_updated_at ? formatDateTime(position.price_updated_at) : 'Sin valorar'}
                        <span className="block text-[10px]">{position.price_source === 'manual' ? 'manual' : position.price_source}</span>
                      </Td>
                      <Td className="text-right">
                        {canWrite && asset && (
                          <button onClick={() => setPriceTarget(asset)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Actualizar precio">
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )
        )}

        {tab === 'transactions' && (
          (transactions.data ?? []).length === 0 ? (
            <EmptyState icon={<Pencil className="h-5 w-5" />} title="Sin operaciones" description="Registra compras, ventas, dividendos, aportes o retiros." />
          ) : (
            <Table>
              <thead className="bg-ink-50/70">
                <tr><Th>Fecha</Th><Th>Operación</Th><Th>Activo</Th><Th className="text-right">Cantidad</Th><Th className="text-right">Precio</Th><Th className="text-right">Monto</Th><Th>Cuenta</Th><Th>Estado</Th><Th /></tr>
              </thead>
              <tbody>
                {(transactions.data ?? []).map((transaction) => (
                  <tr key={transaction.id} className="table-row">
                    <Td className="whitespace-nowrap text-xs text-ink-500">{formatDateTime(transaction.traded_at)}</Td>
                    <Td><Badge tone={transaction.kind === 'buy' ? 'info' : transaction.kind === 'sell' ? 'brand' : 'neutral'}>{KIND_LABEL[transaction.kind]}</Badge></Td>
                    <Td className="text-xs font-medium text-ink-700">{transaction.portfolio_assets?.symbol ?? transaction.portfolios?.name ?? 'Cartera'}</Td>
                    <Td className="text-right text-xs tabular-nums">{Number(transaction.quantity) > 0 ? formatNumber(Number(transaction.quantity), 4) : '—'}</Td>
                    <Td className="text-right text-xs tabular-nums">{transaction.price_cents ? formatMoney(transaction.price_cents, transaction.currency) : '—'}</Td>
                    <Td className="text-right font-medium tabular-nums">{formatMoney(transaction.amount_cents, transaction.currency)}</Td>
                    <Td className="text-xs text-ink-500">{transaction.account_id ? 'Vinculada' : 'Sin cuenta'}</Td>
                    <Td>{transaction.voided_at ? <Badge tone="neutral">Anulada</Badge> : <Badge tone="success">Registrada</Badge>}</Td>
                    <Td className="text-right">
                      {canWrite && !transaction.voided_at && (
                        <button onClick={() => setVoidTarget(transaction)} className="text-[11px] text-ink-400 hover:text-red-600">Anular</button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )
        )}
      </Card>

      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] text-amber-800">
        <CircleDollarSign className="h-3.5 w-3.5" />
        Los precios actuales se ingresan manualmente. Esta cartera no ejecuta compras reales ni se conecta a un broker.
      </div>

      {portfolioModal && (
        <PortfolioModal workspaceId={workspaceId} onClose={() => setPortfolioModal(false)} onSaved={() => { setPortfolioModal(false); invalidate(); }} />
      )}
      {assetModal && portfolios.data && (
        <AssetModal workspaceId={workspaceId} portfolios={portfolios.data} onClose={() => setAssetModal(false)} onSaved={() => { setAssetModal(false); invalidate(); }} />
      )}
      {transactionModal && portfolios.data && assets.data && accounts.data && (
        <TransactionModal
          workspaceId={workspaceId}
          portfolios={portfolios.data}
          assets={assets.data}
          positions={positions.data ?? []}
          accounts={accounts.data}
          onClose={() => setTransactionModal(false)}
          onSaved={() => { setTransactionModal(false); invalidate(); }}
        />
      )}
      {priceTarget && (
        <PriceModal asset={priceTarget} onClose={() => setPriceTarget(null)} onSaved={() => { setPriceTarget(null); invalidate(); }} />
      )}
      <ConfirmDialog
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Anular operación de cartera"
        message={(
          <div className="mt-3 space-y-2">
            <p>Se conservará el registro y se reversará el movimiento de dinero asociado, si existe.</p>
            <Input value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Motivo" />
          </div>
        )}
        confirmLabel="Anular operación"
        loading={voiding}
        onConfirm={async () => {
          if (!voidTarget) return;
          setVoiding(true);
          try {
            await voidPortfolioTransaction(voidTarget.id, voidReason);
            toast.success('Operación anulada y trazabilidad conservada');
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

const KIND_LABEL: Record<PortfolioTransactionKind, string> = {
  buy: 'Compra', sell: 'Venta', dividend: 'Dividendo', fee: 'Comisión',
  contribution: 'Aporte', withdrawal: 'Retiro'
};

function PortfolioModal({ workspaceId, onClose, onSaved }: { workspaceId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [broker, setBroker] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <Modal open onClose={onClose} title="Nueva cartera" description="Puedes separar carteras por broker, estrategia o moneda."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={async () => {
        if (!name.trim()) return toast.error('Escribe un nombre.');
        setSaving(true);
        try {
          await savePortfolio({ workspaceId, name, currency, broker });
          toast.success('Cartera creada');
          onSaved();
        } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo crear'); } finally { setSaving(false); }
      }}>Crear cartera</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre" required className="sm:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Cartera largo plazo" /></Field>
        <Field label="Moneda"><Select value={currency} onChange={(e) => setCurrency(e.target.value)}>{['USD','COP','EUR','MXN'].map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
        <Field label="Broker o plataforma"><Input value={broker} onChange={(e) => setBroker(e.target.value)} placeholder="Opcional" /></Field>
      </div>
    </Modal>
  );
}

function AssetModal({ workspaceId, portfolios, onClose, onSaved }: {
  workspaceId: string; portfolios: Portfolio[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [portfolioId, setPortfolioId] = useState(portfolios[0]?.id ?? '');
  const portfolio = portfolios.find((item) => item.id === portfolioId);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [exchange, setExchange] = useState('');
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <Modal open onClose={onClose} title="Nuevo activo" description="Registra la empresa o activo que vas a seguir."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={async () => {
        if (!portfolioId || !symbol.trim() || !name.trim()) return toast.error('Completa cartera, símbolo y nombre.');
        setSaving(true);
        try {
          await savePortfolioAsset({
            workspaceId, portfolioId, symbol, name, exchange,
            currency: portfolio?.currency ?? 'USD', priceCents: parseAmountToCents(price)
          });
          toast.success('Activo agregado');
          onSaved();
        } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo agregar'); } finally { setSaving(false); }
      }}>Agregar activo</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cartera" required className="sm:col-span-2">
          <Select value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)}>
            {portfolios.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.currency}</option>)}
          </Select>
        </Field>
        <Field label="Símbolo" required><Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="NVDA" /></Field>
        <Field label="Nombre" required><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="NVIDIA Corporation" /></Field>
        <Field label="Bolsa / mercado"><Input value={exchange} onChange={(e) => setExchange(e.target.value)} placeholder="NASDAQ" /></Field>
        <Field label="Precio actual (opcional)" hint="Puedes actualizarlo después."><Input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="180,00" inputMode="decimal" /></Field>
      </div>
    </Modal>
  );
}

function TransactionModal({ workspaceId, portfolios, assets, positions, accounts, onClose, onSaved }: {
  workspaceId: string; portfolios: Portfolio[]; assets: PortfolioAsset[]; positions: PortfolioPosition[];
  accounts: AccountBalance[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [portfolioId, setPortfolioId] = useState(portfolios[0]?.id ?? '');
  const portfolio = portfolios.find((item) => item.id === portfolioId);
  const portfolioAssets = assets.filter((asset) => asset.portfolio_id === portfolioId);
  const [kind, setKind] = useState<PortfolioTransactionKind>('buy');
  const [assetId, setAssetId] = useState(portfolioAssets[0]?.id ?? '');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const needsQuantity = kind === 'buy' || kind === 'sell';
  const needsAsset = needsQuantity || kind === 'dividend' || kind === 'fee';
  const position = positions.find((item) => item.asset_id === assetId);
  const estimated = needsQuantity
    ? Math.round((Number(quantity.replace(',', '.')) || 0) * parseAmountToCents(price)) + (kind === 'buy' ? parseAmountToCents(fee) : -parseAmountToCents(fee))
    : parseAmountToCents(amount);

  const submit = async () => {
    if (needsAsset && !assetId) return toast.error('Selecciona un activo.');
    if (needsQuantity && (!Number(quantity.replace(',', '.')) || parseAmountToCents(price) <= 0)) return toast.error('Completa cantidad y precio.');
    if (!needsQuantity && parseAmountToCents(amount) <= 0) return toast.error('El monto debe ser mayor que cero.');
    setSaving(true);
    try {
      await registerPortfolioTransaction({
        workspaceId,
        portfolioId,
        assetId: needsAsset ? assetId : null,
        kind,
        quantity: needsQuantity ? Number(quantity.replace(',', '.')) : 0,
        priceCents: needsQuantity ? parseAmountToCents(price) : 0,
        feeCents: parseAmountToCents(fee),
        amountCents: needsQuantity ? 0 : parseAmountToCents(amount),
        currency: portfolio?.currency ?? 'USD',
        accountId: accountId || null,
        tradedAt: new Date(`${date}T12:00:00`).toISOString(),
        notes
      });
      toast.success('Operación registrada');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo registrar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Registrar operación de cartera" size="lg"
      description="Si eliges una cuenta, el dinero se refleja en el libro financiero. La valoración de mercado no se mezcla con el efectivo."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={submit} loading={saving}>Registrar</Button></>}>
      <div className="mb-4 flex flex-wrap gap-1">
        {(Object.keys(KIND_LABEL) as PortfolioTransactionKind[]).map((value) => (
          <button key={value} onClick={() => { setKind(value); setAssetId(portfolioAssets[0]?.id ?? ''); }}
            className={cn('rounded-lg px-3 py-1.5 text-xs font-medium transition', kind === value ? 'bg-ink-950 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200')}>
            {KIND_LABEL[value]}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cartera"><Select value={portfolioId} onChange={(e) => { setPortfolioId(e.target.value); setAssetId(''); }}>{portfolios.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.currency}</option>)}</Select></Field>
        {needsAsset && (
          <Field label="Activo" required>
            <Select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
              <option value="">Selecciona…</option>
              {portfolioAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.symbol} · {asset.name}</option>)}
            </Select>
          </Field>
        )}
        {needsQuantity && (
          <>
            <Field label="Cantidad" required hint={kind === 'sell' && position ? `Disponible: ${formatNumber(Number(position.quantity), 4)}` : undefined}>
              <Input value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" placeholder="2" />
            </Field>
            <Field label="Precio unitario" required><Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="180,00" /></Field>
          </>
        )}
        {!needsQuantity && <Field label="Monto" required><Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0,00" /></Field>}
        <Field label="Comisión"><Input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" placeholder="0,00" /></Field>
        <Field label="Fecha"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Cuenta de dinero" hint="Opcional. Si la eliges, se crea el movimiento de caja.">
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Sin movimiento de caja</option>
            {accounts.filter((account) => account.currency === portfolio?.currency).map((account) => <option key={account.account_id} value={account.account_id}>{account.name}</option>)}
          </Select>
        </Field>
        <Field label="Notas" className="sm:col-span-2"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" /></Field>
      </div>
      <div className="mt-4 flex items-center justify-between rounded-xl bg-ink-50 px-3 py-2 text-xs">
        <span className="text-ink-500">Monto estimado de la operación</span>
        <span className="font-semibold tabular-nums text-ink-900">{formatMoney(Math.max(estimated, 0), portfolio?.currency ?? 'USD')}</span>
      </div>
    </Modal>
  );
}

function PriceModal({ asset, onClose, onSaved }: { asset: PortfolioAsset; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [price, setPrice] = useState(asset.current_price_cents ? (asset.current_price_cents / 100).toFixed(2) : '');
  const [saving, setSaving] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Actualizar ${asset.symbol}`} description="Precio manual usado para valorar la posición. No es una cotización en tiempo real."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={async () => {
        setSaving(true);
        try {
          await updatePortfolioPrice(asset.id, parseAmountToCents(price));
          toast.success('Precio actualizado');
          onSaved();
        } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo actualizar'); } finally { setSaving(false); }
      }}>Guardar precio</Button></>}>
      <Field label="Precio actual" hint={`${asset.name} · ${asset.currency}`}>
        <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0,00" />
      </Field>
    </Modal>
  );
}
