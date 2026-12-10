import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, FileText, Package, Search, ShoppingBag, Users } from 'lucide-react';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { globalSearch } from '@/lib/api';
import { formatDate } from '@/lib/format';

const QUICK_LINKS = [
  { label: 'Dashboard', to: '/', hint: 'Indicadores del negocio' },
  { label: 'Ventas', to: '/ventas', hint: 'Registrar o importar ventas' },
  { label: 'Centro financiero', to: '/finanzas', hint: 'Cuentas, gastos y movimientos' },
  { label: 'Cartera de inversiones', to: '/inversiones', hint: 'Acciones y activos' },
  { label: 'Pagos y obligaciones', to: '/pagos', hint: 'Pagar a creadores y proveedores' },
  { label: 'Documentos', to: '/documentos', hint: 'Facturas, recibos y contratos' },
  { label: 'Configuración', to: '/configuracion', hint: 'Equipo, Hotmart, IA y respaldos' }
];

export function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { workspaceId } = useWorkspace();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState('');

  useEffect(() => {
    if (open) {
      setTerm('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const results = useQuery({
    queryKey: ['global-search', workspaceId, term],
    queryFn: () => globalSearch(workspaceId, term),
    enabled: open && term.trim().length >= 2,
    staleTime: 5_000
  });

  const filteredQuickLinks = useMemo(
    () => QUICK_LINKS.filter((link) => link.label.toLowerCase().includes(term.toLowerCase())),
    [term]
  );

  if (!open) return null;

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  return (
    <div className="no-print fixed inset-0 z-[80] flex items-start justify-center bg-ink-950/45 p-4 pt-[10vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-ink-200 bg-surface shadow-pop animate-in" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-ink-100 px-4">
          <Search className="h-4 w-4 text-ink-400" />
          <input
            ref={inputRef}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Buscar creadores, productos, ventas, documentos o secciones…"
            className="h-12 flex-1 bg-transparent text-sm text-ink-900 outline-none placeholder:text-ink-400"
          />
          <kbd className="kbd">Esc</kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {term.trim().length < 2 && (
            <div>
              <p className="px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400">Ir a</p>
              {filteredQuickLinks.map((link) => (
                <button key={link.to} onClick={() => go(link.to)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-ink-50">
                  <ArrowRight className="h-4 w-4 text-ink-400" />
                  <span className="flex-1">
                    <span className="block text-sm font-medium text-ink-800">{link.label}</span>
                    <span className="block text-[11px] text-ink-400">{link.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {term.trim().length >= 2 && (
            <div className="space-y-3">
              {results.isLoading && <p className="px-3 py-4 text-xs text-ink-400">Buscando…</p>}
              {!results.isLoading && !results.data && <p className="px-3 py-4 text-xs text-ink-400">Escribe al menos dos caracteres.</p>}
              {results.data && (
                <>
                  <ResultGroup icon={<Users className="h-3.5 w-3.5" />} title="Creadores">
                    {results.data.creators.map((item) => (
                      <ResultRow key={item.id} title={item.name} detail={item.email ?? ''} onClick={() => go(`/creadores/${item.id}`)} />
                    ))}
                  </ResultGroup>
                  <ResultGroup icon={<Package className="h-3.5 w-3.5" />} title="Productos">
                    {results.data.products.map((item) => (
                      <ResultRow key={item.id} title={item.name} detail="" onClick={() => go('/productos')} />
                    ))}
                  </ResultGroup>
                  <ResultGroup icon={<ShoppingBag className="h-3.5 w-3.5" />} title="Ventas">
                    {results.data.sales.map((item) => (
                      <ResultRow key={item.id} title={item.buyer_name ?? item.transaction_code ?? 'Venta'} detail={formatDate(item.sale_date)} onClick={() => go('/ventas')} />
                    ))}
                  </ResultGroup>
                  <ResultGroup icon={<FileText className="h-3.5 w-3.5" />} title="Documentos">
                    {results.data.documents.map((item) => (
                      <ResultRow key={item.id} title={item.number ?? 'Documento'} detail={item.counterparty_name ?? ''} onClick={() => go('/documentos')} />
                    ))}
                  </ResultGroup>
                  {!results.data.creators.length && !results.data.products.length && !results.data.sales.length && !results.data.documents.length && (
                    <p className="px-3 py-6 text-center text-xs text-ink-400">Sin coincidencias.</p>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-ink-100 px-4 py-2 text-[10px] text-ink-400">
          <span><kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">K</kbd></span>
          <span>Enter para abrir</span>
          <span className="ml-auto">Búsqueda dentro de este espacio</span>
        </div>
      </div>
    </div>
  );
}

function ResultGroup({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  const hasChildren = Array.isArray(children) ? children.some(Boolean) : Boolean(children);
  if (!hasChildren) return null;
  return (
    <div>
      <p className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400">{icon}{title}</p>
      {children}
    </div>
  );
}

function ResultRow({ title, detail, onClick }: { title: string; detail: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-ink-50">
      <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink-800">{title}</span>
        {detail && <span className="block truncate text-[11px] text-ink-400">{detail}</span>}
      </span>
      <ArrowRight className="h-3.5 w-3.5 text-ink-300" />
    </button>
  );
}
