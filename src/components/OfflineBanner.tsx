import { useEffect, useState } from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { listPending, flushPending } from '@/lib/offline';
import { useToast } from './ui';

export function useOfflineQueue() {
  const [pending, setPending] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = () => listPending().then((items) => { if (active) setPending(items.length); }).catch(() => undefined);
    void refresh();
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
    };
  }, []);
  return pending;
}

export function OfflineBanner() {
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const toast = useToast();

  const refresh = async () => setPending((await listPending()).length);

  useEffect(() => {
    void refresh();
    const goOnline = () => {
      setOnline(true);
      void flushPending().then(refresh).catch(() => undefined);
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.clearInterval(timer);
    };
  }, []);

  const sync = async () => {
    setSyncing(true);
    try {
      const result = await flushPending();
      await refresh();
      if (result.failed > 0) toast.error(`${result.failed} operación(es) no se pudieron sincronizar.`);
      else if (result.sent > 0) toast.success(`${result.sent} operación(es) sincronizadas.`);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="no-print">
      {!online && (
        <div className="flex items-center justify-between gap-3 bg-amber-500 px-4 py-1.5 text-xs font-medium text-amber-950">
          <span className="flex items-center gap-1.5"><CloudOff className="h-3.5 w-3.5" /> Sin conexión. Puedes registrar gastos e ingresos; quedarán pendientes en este dispositivo.</span>
          {pending > 0 && <span>{pending} pendiente(s)</span>}
        </div>
      )}
      {online && pending > 0 && (
        <div className="flex items-center justify-between gap-3 bg-sky-600 px-4 py-1.5 text-xs font-medium text-white">
          <span>{pending} operación(es) pendientes de sincronizar.</span>
          <button onClick={sync} disabled={syncing} className="flex items-center gap-1 rounded bg-white/15 px-2 py-0.5 hover:bg-white/25 disabled:opacity-60">
            <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} /> Sincronizar
          </button>
        </div>
      )}
    </div>
  );
}
