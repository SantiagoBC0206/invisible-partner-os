import { openDB, type DBSchema } from 'idb';
import { createExpense } from './api';

export interface PendingExpense {
  id?: number;
  kind: 'expense';
  payload: Parameters<typeof createExpense>[0];
  createdAt: string;
  attempts: number;
  lastError?: string;
}

interface OfflineSchema extends DBSchema {
  pending: { key: number; value: PendingExpense; indexes: { 'by-created': string } };
}

const dbPromise = openDB<OfflineSchema>('invisible-partner-os', 1, {
  upgrade(db) {
    const store = db.createObjectStore('pending', { keyPath: 'id', autoIncrement: true });
    store.createIndex('by-created', 'createdAt');
  }
});

export async function enqueueExpense(payload: PendingExpense['payload']) {
  const db = await dbPromise;
  await db.add('pending', { kind: 'expense', payload, createdAt: new Date().toISOString(), attempts: 0 });
}

export async function listPending(): Promise<PendingExpense[]> {
  const db = await dbPromise;
  return db.getAll('pending');
}

export async function removePending(id: number) {
  const db = await dbPromise;
  await db.delete('pending', id);
}

export async function markFailed(id: number, error: string) {
  const db = await dbPromise;
  const item = await db.get('pending', id);
  if (!item) return;
  await db.put('pending', { ...item, attempts: item.attempts + 1, lastError: error });
}

export async function flushPending(): Promise<{ sent: number; failed: number }> {
  const items = await listPending();
  let sent = 0;
  let failed = 0;
  for (const item of items) {
    try {
      await createExpense(item.payload);
      if (item.id) await removePending(item.id);
      sent += 1;
    } catch (err) {
      failed += 1;
      if (item.id) await markFailed(item.id, err instanceof Error ? err.message : String(err));
    }
  }
  return { sent, failed };
}
