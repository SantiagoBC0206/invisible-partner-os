import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  ArrowRightLeft, ChevronDown, FileText, Handshake, LayoutDashboard, LogOut, Menu, Package,
  Settings, ShoppingBag, Users, Wallet, X, Coins
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { initials } from '@/lib/format';
import { useAuth } from '@/features/auth/AuthProvider';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { OfflineBanner } from './OfflineBanner';
import { Badge } from './ui';

const NAV = [
  {
    group: 'Operación',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/ventas', label: 'Ventas', icon: ShoppingBag },
      { to: '/finanzas', label: 'Finanzas', icon: Wallet },
      { to: '/liquidaciones', label: 'Liquidaciones', icon: Handshake }
    ]
  },
  {
    group: 'Catálogo',
    items: [
      { to: '/creadores', label: 'Creadores', icon: Users },
      { to: '/asociaciones', label: 'Asociaciones', icon: Handshake },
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
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const current = memberships.find((m) => m.workspace_id === workspaceId);
  const displayName = profile?.full_name || profile?.email || user?.email || 'Usuario';

  const logout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-ink-950 text-white">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-500 text-xs font-bold text-ink-950">IP</span>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold tracking-wide">INVISIBLE PARTNER</p>
          <p className="text-[10px] uppercase tracking-[0.18em] text-white/40">Operating System</p>
        </div>
        <button className="ml-auto rounded p-1 text-white/50 hover:bg-white/10 lg:hidden" onClick={() => setMobileOpen(false)}>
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
                    'group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition',
                    isActive ? 'bg-white/10 text-white' : 'text-white/55 hover:bg-white/5 hover:text-white/90'
                  )}
                >
                  {({ isActive }) => (
                    <>
                      <item.icon className={cn('h-4 w-4', isActive ? 'text-brand-400' : 'text-white/40 group-hover:text-white/70')} />
                      {item.label}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-semibold text-white">
            {initials(displayName)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-white/90">{displayName}</p>
            <p className="truncate text-[10px] text-white/40">{ROLE_LABEL[role] ?? role}</p>
          </div>
          <button onClick={logout} className="rounded p-1.5 text-white/40 hover:bg-white/10 hover:text-white" title="Cerrar sesión">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-ink-50">
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-60 lg:block">{sidebar}</aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink-950/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 shadow-pop">{sidebar}</aside>
        </div>
      )}

      <div className="lg:pl-60">
        <OfflineBanner />
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink-200/70 bg-white/85 px-4 backdrop-blur sm:px-6">
          <button className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 lg:hidden" onClick={() => setMobileOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>

          <div className="relative flex min-w-0 items-center gap-1.5">
            <Coins className="h-3.5 w-3.5 shrink-0 text-ink-400" />
            {memberships.length > 1 ? (
              <div className="relative">
                <select
                  value={workspaceId}
                  onChange={(e) => switchWorkspace(e.target.value)}
                  className="max-w-[220px] appearance-none rounded-md border border-transparent bg-transparent py-1 pl-1 pr-6 text-sm font-medium text-ink-800 outline-none hover:border-ink-200 focus:border-ink-300"
                >
                  {memberships.map((m) => (
                    <option key={m.workspace_id} value={m.workspace_id}>{m.workspaces?.name ?? 'Espacio'}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-1 top-1.5 h-3.5 w-3.5 text-ink-400" />
              </div>
            ) : (
              <span className="truncate text-sm font-medium text-ink-800">{current?.workspaces?.name ?? 'Mi negocio'}</span>
            )}
            <Badge tone={role === 'viewer' ? 'neutral' : 'brand'} className="hidden sm:inline-flex">{ROLE_LABEL[role] ?? role}</Badge>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-xs text-ink-400 sm:block">{current?.workspaces?.base_currency ?? 'COP'}</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink-950 text-[10px] font-semibold text-white">
              {initials(displayName)}
            </span>
          </div>
        </header>

        <main className="p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-[1400px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
