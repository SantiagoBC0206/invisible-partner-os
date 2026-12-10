import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRightLeft, Bell, ChevronDown, FileText, HandCoins, LayoutDashboard, LineChart,
  LogOut, Menu, Moon, Package, Pin, PinOff, Search, Settings, ShoppingBag, Sun,
  Users, Wallet, X
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { initials } from '@/lib/format';
import { useAuth } from '@/features/auth/AuthProvider';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { useTheme } from '@/lib/theme';
import { useFxAutoSync } from '@/lib/useFxAuto';
import { fetchDashboard, fetchPaymentObligations } from '@/lib/api';
import { monthEndISO, monthStartISO } from '@/lib/format';
import { OfflineBanner, useOfflineQueue } from './OfflineBanner';
import { Badge } from './ui';
import { GlobalSearch } from './GlobalSearch';
import { AssistantWidget } from '@/features/assistant/AssistantWidget';

const NAV = [
  {
    group: 'Operación',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/ventas', label: 'Ventas', icon: ShoppingBag },
      { to: '/finanzas', label: 'Finanzas', icon: Wallet },
      { to: '/inversiones', label: 'Inversiones', icon: LineChart },
      { to: '/pagos', label: 'Pagos y obligaciones', icon: HandCoins }
    ]
  },
  {
    group: 'Catálogo',
    items: [
      { to: '/creadores', label: 'Creadores', icon: Users },
      { to: '/asociaciones', label: 'Asociaciones', icon: HandCoins },
      { to: '/productos', label: 'Productos', icon: Package }
    ]
  },
  {
    group: 'Control',
    items: [
      { to: '/divisas', label: 'Divisas', icon: ArrowRightLeft },
      { to: '/documentos', label: 'Documentos', icon: FileText },
      { to: '/configuracion', label: 'Configuración', icon: Settings }
    ]
  }
] as const;

const ROLE_LABEL: Record<string, string> = {
  owner: 'Propietario', admin: 'Administrador', operator: 'Operador', viewer: 'Solo lectura'
};

export function AppShell() {
  const { profile, user, signOut } = useAuth();
  const { memberships, workspaceId, role, switchWorkspace } = useWorkspace();
  const { theme, resolved, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const [pinned, setPinned] = useState(() => localStorage.getItem('ipo-sidebar-pinned') === '1');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const closeTimer = useRef<number | null>(null);

  const current = memberships.find((m) => m.workspace_id === workspaceId);
  const displayName = profile?.full_name || profile?.email || user?.email || 'Usuario';
  const sidebarVisible = pinned || hoverOpen;
  const pending = useOfflineQueue();
  useFxAutoSync(workspaceId);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setNotificationsOpen(false);
  }, [location.pathname]);

  const persistPinned = (next: boolean) => {
    setPinned(next);
    localStorage.setItem('ipo-sidebar-pinned', next ? '1' : '0');
  };

  const scheduleClose = () => {
    if (pinned) return;
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setHoverOpen(false), 260);
  };

  const openSidebar = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    setHoverOpen(true);
  };

  const logout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-ink-950 text-white">
      <div className="flex h-16 items-center gap-2.5 px-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-xs font-bold text-ink-950">IP</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-semibold tracking-[0.14em]">INVISIBLE PARTNER OS</p>
          <p className="truncate text-[9px] uppercase tracking-[0.13em] text-white/40">Sistema Operativo de Socio Invisible</p>
        </div>
        <button
          onClick={() => persistPinned(!pinned)}
          className="rounded-lg p-1.5 text-white/45 hover:bg-white/10 hover:text-white"
          title={pinned ? 'Desfijar menú' : 'Fijar menú abierto'}
        >
          {pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
        <button className="rounded-lg p-1.5 text-white/45 hover:bg-white/10 lg:hidden" onClick={() => setMobileOpen(false)}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="mt-2 flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {NAV.map((section) => (
          <div key={section.group}>
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/30">{section.group}</p>
            <div className="space-y-0.5">
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={'end' in item ? item.end : false}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) => cn(
                    'sidebar-link group',
                    isActive ? 'bg-white/10 text-white' : 'text-white/55 hover:bg-white/5 hover:text-white/90'
                  )}
                >
                  {({ isActive }) => (
                    <>
                      <item.icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-brand-400' : 'text-white/40 group-hover:text-white/70')} />
                      <span className="truncate">{item.label}</span>
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <button onClick={() => navigate('/configuracion')} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-white/5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-semibold text-white">
            {initials(displayName)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-white/90">{displayName}</span>
            <span className="block truncate text-[10px] text-white/40">{ROLE_LABEL[role] ?? role}</span>
          </span>
        </button>
        <button onClick={logout} className="mt-1 flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-[11px] text-white/40 hover:bg-white/5 hover:text-white">
          <LogOut className="h-3.5 w-3.5" /> Cerrar sesión
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-ink-50">
      <div
        className="no-print fixed left-0 top-0 z-[45] hidden h-12 w-12 lg:block"
        onMouseEnter={openSidebar}
        aria-hidden
      />

      <aside
        className={cn(
          'no-print fixed inset-y-0 left-0 z-50 hidden w-64 transition-transform duration-300 ease-out lg:block',
          sidebarVisible ? 'translate-x-0 shadow-pop' : '-translate-x-full'
        )}
        onMouseEnter={openSidebar}
        onMouseLeave={scheduleClose}
      >
        {sidebar}
      </aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink-950/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 shadow-pop">{sidebar}</aside>
        </div>
      )}

      <div className="min-h-dvh">
        <OfflineBanner />
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-ink-200/70 glass px-3 sm:px-5">
          <button className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir navegación">
            <Menu className="h-5 w-5" />
          </button>
          <button
            onClick={() => setHoverOpen((v) => !v)}
            className="hidden rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 lg:block"
            title="Mostrar navegación"
          >
            <Menu className="h-5 w-5" />
          </button>

          <button
            onClick={() => setSearchOpen(true)}
            className="flex h-9 min-w-0 items-center gap-2 rounded-xl border border-ink-200 bg-surface px-3 text-left text-xs text-ink-400 transition hover:border-ink-300 sm:w-64"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden flex-1 sm:block">Buscar en el espacio…</span>
            <kbd className="kbd hidden sm:inline-flex">Ctrl K</kbd>
          </button>

          <div className="relative ml-1 flex min-w-0 items-center">
            {memberships.length > 1 ? (
              <div className="relative min-w-0">
                <select
                  value={workspaceId}
                  onChange={(e) => switchWorkspace(e.target.value)}
                  className="max-w-[170px] appearance-none rounded-lg border border-transparent bg-transparent py-1 pl-1 pr-6 text-sm font-medium text-ink-800 outline-none hover:border-ink-200 focus:border-ink-300 sm:max-w-[240px]"
                >
                  {memberships.map((membership) => (
                    <option key={membership.workspace_id} value={membership.workspace_id}>{membership.workspaces?.name ?? 'Espacio'}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-1 top-1.5 h-3.5 w-3.5 text-ink-400" />
              </div>
            ) : (
              <span className="truncate text-sm font-medium text-ink-800">{current?.workspaces?.name ?? 'Mi negocio'}</span>
            )}
            <Badge tone={role === 'viewer' ? 'neutral' : 'brand'} className="ml-1 hidden sm:inline-flex">{ROLE_LABEL[role] ?? role}</Badge>
          </div>

          <div className="ml-auto flex items-center gap-1">
            {pending > 0 && (
              <span className="hidden rounded-full bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-700 sm:block">
                {pending} pendiente{pending === 1 ? '' : 's'}
              </span>
            )}
            <button onClick={toggle} className="rounded-lg p-2 text-ink-500 hover:bg-ink-100" title={`Tema ${theme === 'system' ? 'del sistema' : theme}`}>
              {resolved === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => setNotificationsOpen((v) => !v)}
              className="relative rounded-lg p-2 text-ink-500 hover:bg-ink-100"
              title="Notificaciones"
            >
              <Bell className="h-4 w-4" />
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-brand-500" />
            </button>
            <span className="ml-1 flex h-8 w-8 items-center justify-center rounded-full bg-ink-950 text-[10px] font-semibold text-white">
              {initials(displayName)}
            </span>
          </div>

          {notificationsOpen && (
            <NotificationsPanel workspaceId={workspaceId} onClose={() => setNotificationsOpen(false)} />
          )}
        </header>

        <main className="p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-[1440px]">
            <Outlet />
          </div>
        </main>
      </div>

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      <AssistantWidget />
    </div>
  );
}

function NotificationsPanel({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const navigate = useNavigate();
  const dashboard = useQuery({
    queryKey: ['dashboard-notifications', workspaceId],
    queryFn: () => fetchDashboard(workspaceId, monthStartISO(), monthEndISO()),
    staleTime: 60_000
  });
  const obligations = useQuery({
    queryKey: ['obligations-notifications', workspaceId],
    queryFn: () => fetchPaymentObligations(workspaceId),
    staleTime: 60_000
  });

  const alerts = dashboard.data?.alerts ?? [];
  const due = (obligations.data ?? []).filter((item) => item.due_date && new Date(`${item.due_date}T23:59:59`) < new Date());
  const items = [
    ...alerts.map((alert) => ({ title: alert.title, detail: alert.detail, to: alert.link, tone: alert.level })),
    ...due.slice(0, 3).map((item) => ({
      title: `Obligación vencida: ${item.beneficiary_name}`,
      detail: item.description,
      to: '/pagos',
      tone: 'warning' as const
    }))
  ];

  return (
    <div className="absolute right-2 top-[52px] w-[min(360px,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-ink-200 bg-surface shadow-pop animate-in">
      <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
        <p className="text-sm font-semibold text-ink-900">Notificaciones</p>
        <button onClick={onClose} className="rounded p-1 text-ink-400 hover:bg-ink-100"><X className="h-3.5 w-3.5" /></button>
      </div>
      <div className="max-h-80 overflow-y-auto p-2">
        {!items.length && <p className="px-3 py-6 text-center text-xs text-ink-400">Todo al día. No hay alertas pendientes.</p>}
        {items.map((item, index) => (
          <button
            key={`${item.title}-${index}`}
            onClick={() => { onClose(); navigate(item.to); }}
            className="flex w-full items-start gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-ink-50"
          >
            <span className={cn('mt-1 h-2 w-2 shrink-0 rounded-full',
              item.tone === 'error' ? 'bg-red-500' : item.tone === 'warning' ? 'bg-amber-500' : 'bg-sky-500')} />
            <span>
              <span className="block text-xs font-medium text-ink-800">{item.title}</span>
              <span className="block text-[11px] leading-snug text-ink-500">{item.detail}</span>
            </span>
          </button>
        ))}
      </div>
      <button onClick={() => { onClose(); navigate('/configuracion'); }} className="block w-full border-t border-ink-100 px-4 py-2.5 text-center text-[11px] font-medium text-ink-500 hover:bg-ink-50 hover:text-ink-800">
        Configurar notificaciones
      </button>
    </div>
  );
}
