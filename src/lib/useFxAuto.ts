import { useEffect } from 'react';
import { syncTrm } from './api';

const TEN_MINUTES = 10 * 60 * 1000;
const FIFTEEN_MINUTES = 15 * 60 * 1000;

export function useFxAutoSync(workspaceId: string) {
  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    const key = `ipo-fx-sync-${workspaceId}`;
    const run = async (force = false) => {
      if (!navigator.onLine) return;
      const last = Number(localStorage.getItem(key) ?? 0);
      if (!force && Date.now() - last < TEN_MINUTES) return;
      try {
        await syncTrm(workspaceId);
        if (active) localStorage.setItem(key, String(Date.now()));
      } catch {
        // The last valid rate stays in the database; UI shows its age.
      }
    };
    void run();
    const timer = window.setInterval(() => { void run(); }, FIFTEEN_MINUTES);
    const onOnline = () => { void run(); };
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [workspaceId]);
}
