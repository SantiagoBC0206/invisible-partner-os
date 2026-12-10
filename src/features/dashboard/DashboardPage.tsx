import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import {
  AlertCircle, ArrowUpRight, Banknote, CircleDollarSign, HandCoins, Percent,
  ShoppingBag, TrendingDown, TrendingUp, Wallet
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Stat } from '@/components/ui';
import {
  fetchDashboard, fetchFxStatus, fetchPaymentObligations, fetchPortfolioPositions, fetchSyncRuns
} from '@/lib/api';
import { formatMoney, formatNumber, formatPctFromBps, monthLabel, monthEndISO, monthStartISO, todayISO } from '@/lib/format';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import type { DashboardSummary } from '@/types/models';
import { cn } from '@/lib/utils';

type Preset = 'month' | 'last' | 'quarter' | 'year';

function rangeFor(preset: Preset): { from: string; to: string; label: string } {
  const now = new Date();
  if (preset === 'month') {
    return { from: monthStartISO(), to: monthEndISO(), label: 'Este mes' };
  }
  if (preset === 'last') {
    const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const to = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), label: 'Mes anterior' };
  }
  if (preset === 'quarter') {
    const from = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    return { from: from.toISOString().slice(0, 10), to: todayISO(), label: 'Últimos 90 días' };
  }
  return { from: `${now.getFullYear()}-01-01`, to: todayISO(), label: 'Este año' };
}

export function DashboardPage() {
  const { workspaceId } = useWorkspace();
  const [preset, setPreset] = useState<Preset>('month');
  const range = useMemo(() => rangeFor(preset), [preset]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard', workspaceId, range.from, range.to],
    queryFn: () => fetchDashboard(workspaceId, range.from, range.to)
  });
  const portfolio = useQuery({ queryKey: ['portfolio-positions', workspaceId], queryFn: () => fetchPortfolioPositions(workspaceId) });
  const obligations = useQuery({ queryKey: ['payment-obligations', workspaceId], queryFn: () => fetchPaymentObligations(workspaceId) });
  const fxStatus = useQuery({ queryKey: ['fx-status', workspaceId], queryFn: () => fetchFxStatus(workspaceId) });
  const syncs = useQuery({ queryKey: ['syncs', workspaceId], queryFn: () => fetchSyncRuns(workspaceId) });
  const previousRange = useMemo(() => {
    const now = new Date();
    return {
      from: new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 10),
      to: new Date(now.getFullYear(), now.getMonth(), 0).toISOString().slice(0, 10)
    };
  }, []);
  const previousMonth = useQuery({
    queryKey: ['dashboard-previous', workspaceId, previousRange.from, previousRange.to],
    queryFn: () => fetchDashboard(workspaceId, previousRange.from, previousRange.to),
    enabled: preset === 'month'
  });

  if (isLoading) return <LoadingBlock label="Calculando indicadores…" />;
  if (error || !data) return <ErrorBlock message={(error as Error)?.message ?? 'No se pudo cargar el dashboard.'} onRetry={() => { void refetch(); }} />;

  return (
    <DashboardView
      data={data}
      preset={preset}
      onPreset={setPreset}
      rangeLabel={range.label}
      positions={portfolio.data ?? []}
      obligations={obligations.data ?? []}
      fxStatus={fxStatus.data ?? []}
      syncs={syncs.data ?? []}
      previousNetCents={preset === 'month' ? previousMonth.data?.kpis.net_revenue_cents ?? null : null}
    />
  );
}

function DashboardView({
  data, preset, onPreset, rangeLabel, positions, obligations, fxStatus, syncs, previousNetCents
}: {
  data: DashboardSummary; preset: Preset; onPreset: (p: Preset) => void; rangeLabel: string;
  positions: import('@/types/models').PortfolioPosition[];
  obligations: import('@/types/models').PaymentObligation[];
  fxStatus: import('@/types/models').FxRateStatus[];
  syncs: import('@/types/models').SyncRun[];
  previousNetCents: number | null;
}) {
  const k = data.kpis;
  const currency = data.base_currency;
  const hasData = k.sales_count > 0 || k.expenses_cents > 0 || k.net_revenue_cents !== 0;
  const latestRate = (from: string, to: string) => {
    if (from === to) return 1;
    const direct = fxStatus.find((item) => item.base_currency === from && item.quote_currency === to);
    if (direct) return direct.rate;
    const inverse = fxStatus.find((item) => item.base_currency === to && item.quote_currency === from);
    if (inverse) return 1 / inverse.rate;
    const fromUsd = from === 'USD' ? 1
      : fxStatus.find((item) => item.base_currency === from && item.quote_currency === 'USD')?.rate
        ?? (fxStatus.find((item) => item.base_currency === 'USD' && item.quote_currency === from)
          ? 1 / fxStatus.find((item) => item.base_currency === 'USD' && item.quote_currency === from)!.rate : null);
    const toUsd = to === 'USD' ? 1
      : fxStatus.find((item) => item.base_currency === to && item.quote_currency === 'USD')?.rate
        ?? (fxStatus.find((item) => item.base_currency === 'USD' && item.quote_currency === to)
          ? 1 / fxStatus.find((item) => item.base_currency === 'USD' && item.quote_currency === to)!.rate : null);
    return fromUsd && toUsd ? toUsd / fromUsd : null;
  };
  const converted = (cents: number, from: string) => {
    const rate = latestRate(from, currency);
    return rate ? Math.round(cents * rate) : null;
  };
  const portfolioRows = positions.map((item) => ({
    ...item,
    invested_base: converted(item.invested_cents, item.currency),
    value_base: converted(item.market_value_cents, item.currency),
    pnl_base: converted(item.unrealized_cents, item.currency)
  }));
  const unconvertedPositions = portfolioRows.filter((item) => item.value_base === null).length;
  const portfolioInvested = portfolioRows.reduce((sum, item) => sum + (item.invested_base ?? 0), 0);
  const portfolioValue = portfolioRows.reduce((sum, item) => sum + (item.value_base ?? 0), 0);
  const portfolioPnl = portfolioRows.reduce((sum, item) => sum + (item.pnl_base ?? 0), 0);
  const pendingPayables = obligations.reduce((sum, item) => sum + (converted(item.pending_cents, item.currency) ?? 0), 0);
  const overdue = obligations.filter((item) => item.due_date && new Date(`${item.due_date}T23:59:59`) < new Date());
  const staleFx = fxStatus.filter((item) => item.age_days > 7);
  const stalePortfolio = positions.filter((item) => Number(item.quantity) > 0 && (!item.price_updated_at || Date.now() - new Date(item.price_updated_at).getTime() > 30 * 86400000));
  const latestSync = syncs[0] ?? null;
  const incomeDropPct = previousNetCents && previousNetCents > 0
    ? Math.round((1 - k.net_revenue_cents / previousNetCents) * 100)
    : 0;
  const clientAlerts = [
    ...(latestSync && (latestSync.status === 'failed' || latestSync.status === 'partial') ? [{
      level: 'error' as const,
      title: 'Última sincronización Hotmart con error',
      detail: latestSync.error || `${latestSync.items_failed} evento(s) no se pudieron procesar.`,
      link: '/configuracion'
    }] : []),
    ...(preset === 'month' && incomeDropPct >= 20 ? [{
      level: 'warning' as const,
      title: `Ingresos netos ${incomeDropPct}% por debajo del mes anterior`,
      detail: 'Revisa ventas, reembolsos y gastos del periodo antes de tomar decisiones.',
      link: '/ventas'
    }] : []),
    ...overdue.slice(0, 2).map((item) => ({
      level: 'warning' as const,
      title: `Obligación vencida: ${item.beneficiary_name}`,
      detail: item.description,
      link: '/pagos'
    })),
    ...staleFx.slice(0, 1).map((item) => ({
      level: 'warning' as const,
      title: `Tasa ${item.base_currency}/${item.quote_currency} desactualizada`,
      detail: `Última vigencia hace ${item.age_days} días.`,
      link: '/divisas'
    })),
    ...(stalePortfolio.length ? [{
      level: 'info' as const,
      title: `${stalePortfolio.length} activo(s) sin valoración reciente`,
      detail: 'Actualiza el precio manual para calcular el rendimiento.',
      link: '/inversiones'
    }] : []),
    ...(unconvertedPositions ? [{
      level: 'warning' as const,
      title: `${unconvertedPositions} posición(es) sin tasa de cambio`,
      detail: `No se pudieron consolidar en ${currency}. Actualiza Divisas.`,
      link: '/divisas'
    }] : [])
  ];
  const allAlerts = [...data.alerts, ...clientAlerts];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={`Visión consolidada en ${currency}. ${rangeLabel}.`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              ['month', 'Este mes'], ['last', 'Mes anterior'], ['quarter', '90 días'], ['year', 'Año']
            ] as [Preset, string][]).map(([value, label]) => (
              <Button key={value} size="sm" variant={preset === value ? 'primary' : 'outline'} onClick={() => onPreset(value)}>
                {label}
              </Button>
            ))}
            <Link to="/ventas"><Button size="sm" variant="secondary" icon={<ShoppingBag className="h-3.5 w-3.5" />}>Registrar venta</Button></Link>
          </div>
        }
      />

      {allAlerts.length > 0 && (
        <div className="mb-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {allAlerts.slice(0, 8).map((alert) => (
            <Link
              key={alert.title}
              to={alert.link}
              className="flex items-start gap-2.5 rounded-xl border border-ink-200 bg-surface p-3 transition hover:border-ink-300 hover:shadow-card"
            >
              <AlertCircle className={
                alert.level === 'error' ? 'mt-0.5 h-4 w-4 shrink-0 text-red-500'
                  : alert.level === 'warning' ? 'mt-0.5 h-4 w-4 shrink-0 text-amber-500'
                    : 'mt-0.5 h-4 w-4 shrink-0 text-sky-500'
              } />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink-800">{alert.title}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-ink-500">{alert.detail}</p>
              </div>
            </Link>
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Ingreso neto"
          value={formatMoney(k.net_revenue_cents, currency)}
          hint={`${formatMoney(k.gross_cents, currency)} bruto · ${formatMoney(k.fees_cents, currency)} comisiones`}
          icon={<CircleDollarSign className="h-4 w-4" />}
          tone="success"
        />
        <Stat
          label="Utilidad del periodo"
          value={formatMoney(k.profit_cents, currency)}
          hint={`Margen ${formatPctFromBps(k.margin_bps)} · ROAS ${formatPctFromBps(k.roas_bps, 0)}`}
          icon={k.profit_cents >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
          tone={k.profit_cents >= 0 ? 'brand' : 'danger'}
        />
        <Stat
          label="Dinero disponible"
          value={formatMoney(k.cash_available_cents, currency)}
          hint={data.cash_by_currency.map((c) => `${c.currency} ${formatMoney(c.balance_cents, c.currency)}`).join(' · ') || 'Sin cuentas'}
          icon={<Wallet className="h-4 w-4" />}
          tone="info"
        />
        <Stat
          label="Ventas aprobadas"
          value={formatNumber(k.sales_count)}
          hint={`Ticket promedio ${formatMoney(k.avg_ticket_cents, currency)}`}
          icon={<ShoppingBag className="h-4 w-4" />}
        />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Cartera de inversiones" value={formatMoney(portfolioValue, currency)} hint={`${formatMoney(portfolioInvested, currency)} invertidos · ${positions.filter((item) => Number(item.quantity) > 0).length} posiciones`} icon={<TrendingUp className="h-4 w-4" />} tone="brand" />
        <Stat label="G/P no realizada" value={formatMoney(portfolioPnl, currency)} hint="Valoración manual, no cotización en tiempo real" icon={portfolioPnl >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />} tone={portfolioPnl >= 0 ? 'success' : 'danger'} />
        <Stat label="Por pagar" value={formatMoney(pendingPayables, currency)} hint={`${obligations.length} obligaciones · ${overdue.length} vencidas`} icon={<HandCoins className="h-4 w-4" />} tone={overdue.length ? 'danger' : 'warning'} />
        <Stat label="Pendiente de recibir" value={formatMoney(k.pending_settlements_cents, currency)} hint="Liquidaciones aprobadas sin pagar" icon={<Banknote className="h-4 w-4" />} tone="info" />
      </div>

      {!hasData && (
        <Card className="mt-3">
          <EmptyState
            icon={<Banknote className="h-5 w-5" />}
            title="Aún no hay operaciones en este periodo"
            description="Empieza registrando una asociación y sus productos, o importa tus ventas de Hotmart."
            action={
              <div className="flex gap-2">
                <Link to="/asociaciones"><Button size="sm">Crear asociación</Button></Link>
                <Link to="/ventas"><Button size="sm" variant="outline">Importar ventas</Button></Link>
              </div>
            }
          />
        </Card>
      )}

      <div className="mt-3 grid gap-3 xl:grid-cols-[1.6fr_1fr]">
        <Card title="Evolución mensual" description="Ingreso neto frente a gastos" bodyClassName="pt-2">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthly} margin={{ top: 10, right: 8, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="netGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#eceef2" vertical={false} />
                <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fontSize: 11, fill: '#687790' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(v) => formatMoney(Number(v), currency, true)} tick={{ fontSize: 11, fill: '#687790' }} axisLine={false} tickLine={false} width={72} />
                <Tooltip content={<MoneyTooltip currency={currency} />} />
                <Area type="monotone" dataKey="net_cents" name="Ingreso neto" stroke="#059669" strokeWidth={2} fill="url(#netGradient)" />
                <Area type="monotone" dataKey="expenses_cents" name="Gastos" stroke="#f97316" strokeWidth={1.6} fillOpacity={0} strokeDasharray="4 3" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Rentabilidad" description="Indicadores clave del periodo">
          <div className="space-y-4">
            <MetricRow label="Margen neto" value={formatPctFromBps(k.margin_bps)} />
            <MetricRow label="ROI sobre inversión" value={formatPctFromBps(k.roi_bps)} hint={formatMoney(k.investments_cents, currency)} />
            <MetricRow label="ROAS publicitario" value={formatPctFromBps(k.roas_bps, 0)} hint={`Gasto en ads ${formatMoney(k.ad_spend_cents, currency)}`} />
            <MetricRow label="Otros ingresos" value={formatMoney(k.other_income_cents, currency)} />
            <MetricRow label="Tasa de reembolso" value={formatPctFromBps(k.refund_rate_bps)} hint={formatMoney(k.refunds_cents, currency)} />
            <MetricRow label="Por pagar a creadores" value={formatMoney(k.pending_settlements_cents, currency)} />
          </div>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <Card title="Productos más rentables" description="Por ingreso neto en el periodo" bodyClassName="p-0">
          {data.top_products.length === 0 ? (
            <EmptyState title="Sin ventas clasificadas" description="Asocia tus productos a las ventas para ver el ranking." />
          ) : (
            <ul className="divide-y divide-ink-100">
              {data.top_products.map((product, index) => (
                <li key={product.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-ink-100 text-xs font-semibold text-ink-500">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink-800">{product.name}</p>
                    <p className="text-[11px] text-ink-400">{formatNumber(product.sales_count)} ventas</p>
                  </div>
                  <span className="text-sm font-semibold text-ink-900">{formatMoney(product.net_cents, currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Asociaciones" description="Rendimiento comercial" bodyClassName="p-0">
          {data.partnerships.length === 0 ? (
            <EmptyState title="Sin asociaciones" description="Crea tu primera asociación con un creador." />
          ) : (
            <ul className="divide-y divide-ink-100">
              {data.partnerships.map((partnership) => (
                <li key={partnership.id}>
                  <Link to={`/asociaciones/${partnership.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-ink-50/60">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-[10px] font-semibold text-brand-700">
                      {partnership.creator_name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink-800">{partnership.name}</p>
                      <p className="truncate text-[11px] text-ink-400">
                        {partnership.creator_name} · {formatPctFromBps(partnership.operator_share_bps, 0)} / {formatPctFromBps(partnership.creator_share_bps, 0)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold text-ink-900">{formatMoney(partnership.net_cents, partnership.currency)}</p>
                      <p className="text-[11px] text-ink-400">{formatNumber(partnership.sales_count)} ventas</p>
                    </div>
                    <ArrowUpRight className="h-3.5 w-3.5 text-ink-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-[1.4fr_1fr]">
        <Card title="Cartera de inversiones" description="Distribución por activo y rendimiento no realizado" bodyClassName="p-0">
          {!positions.some((item) => Number(item.quantity) > 0) ? (
            <EmptyState icon={<TrendingUp className="h-5 w-5" />} title="Sin posiciones" description="Registra acciones o activos para ver su distribución y rendimiento." action={<Link to="/inversiones"><Button size="sm" variant="outline">Abrir inversiones</Button></Link>} />
          ) : (
            <div className="divide-y divide-ink-100">
              {positions.filter((item) => Number(item.quantity) > 0).slice(0, 5).map((item) => {
                const pct = portfolioValue > 0 ? (item.market_value_cents / portfolioValue) * 100 : 0;
                const pnlPct = item.invested_cents > 0 ? (item.unrealized_cents / item.invested_cents) * 100 : 0;
                return (
                  <div key={item.asset_id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink-800">{item.symbol} <span className="text-[11px] font-normal text-ink-400">{item.name}</span></p>
                        <p className="text-[11px] text-ink-400">{formatNumber(Number(item.quantity), 4)} unidades · {formatMoney(item.market_value_cents, item.currency)}</p>
                      </div>
                      <span className={cn('text-sm font-semibold tabular-nums', item.unrealized_cents >= 0 ? 'text-emerald-700' : 'text-red-600')}>{formatMoney(item.unrealized_cents, item.currency)} <span className="text-[10px] font-normal">({pnlPct.toFixed(1)}%)</span></span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.max(2, pct)}%` }} /></div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
        <Card title="Obligaciones próximas" description="Pagos a creadores y proveedores" bodyClassName="p-0">
          {!obligations.length ? (
            <EmptyState icon={<HandCoins className="h-5 w-5" />} title="Sin obligaciones" description="No hay pagos pendientes." />
          ) : (
            <ul className="divide-y divide-ink-100">
              {obligations.slice(0, 5).map((item) => (
                <li key={`${item.source}-${item.obligation_id}`} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink-800">{item.beneficiary_name}</p>
                    <p className="truncate text-[11px] text-ink-400">{item.description}{item.due_date ? ` · vence ${item.due_date}` : ''}</p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-ink-900">{formatMoney(item.pending_cents, item.currency)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-ink-100 px-5 py-2.5 text-right"><Link to="/pagos" className="text-[11px] font-medium text-ink-600 hover:text-ink-900">Ver pagos y obligaciones →</Link></div>
        </Card>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-ink-200 bg-surface px-4 py-3 text-xs text-ink-500">
        <Badge tone="brand"><Percent className="h-3 w-3" /> Precisión financiera</Badge>
        <span>Todos los cálculos se ejecutan en PostgreSQL sobre centavos enteros. Las tasas quedan congeladas por operación.</span>
        <Link to="/documentos" className="ml-auto flex items-center gap-1 font-medium text-ink-700 hover:text-ink-950">
          <HandCoins className="h-3.5 w-3.5" /> Ver documentos
        </Link>
      </div>
    </div>
  );
}

function MetricRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-end justify-between gap-3 border-b border-ink-100 pb-3 last:border-0 last:pb-0">
      <div>
        <p className="text-xs text-ink-500">{label}</p>
        {hint && <p className="text-[11px] text-ink-400">{hint}</p>}
      </div>
      <p className="text-sm font-semibold text-ink-900">{value}</p>
    </div>
  );
}

function MoneyTooltip({ active, payload, label, currency }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-ink-200 bg-surface px-3 py-2 shadow-pop">
      <p className="mb-1 text-[11px] font-medium text-ink-500">{monthLabel(String(label))}</p>
      {payload.map((item: any) => (
        <p key={item.dataKey} className="flex items-center gap-2 text-xs text-ink-700">
          <span className="h-2 w-2 rounded-full" style={{ background: item.color }} />
          {item.name}: <strong>{formatMoney(Number(item.value), currency)}</strong>
        </p>
      ))}
    </div>
  );
}
