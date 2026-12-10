import { openDB, type DBSchema } from 'idb';
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { createExpense, registerMovement } from './api';

export interface PendingExpense {
  id?: number;
  kind: 'expense';
  payload: Parameters<typeof createExpense>[0];
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface PendingMovement {
  id?: number;
  kind: 'movement';
  payload: Parameters<typeof registerMovement>[0];
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export type PendingOperation = PendingExpense | PendingMovement;

interface OfflineSchema extends DBSchema {
  pending: { key: number; value: PendingOperation; indexes: { 'by-created': string } };
  cache: { key: string; value: PersistedClient };
}

const dbPromise = openDB<OfflineSchema>('invisible-partner-os', 2, {
  upgrade(db, oldVersion) {
    if (oldVersion < 1) {
      const store = db.createObjectStore('pending', { keyPath: 'id', autoIncrement: true });
      store.createIndex('by-created', 'createdAt');
    }
    if (oldVersion < 2 && !db.objectStoreNames.contains('cache')) {
      db.createObjectStore('cache');
    }
  }
});

/**
 * Guarda en IndexedDB las consultas ya sincronizadas para que el usuario
 * pueda seguir leyendo información cuando pierde la conexión.
 */
export const queryCachePersister: Persister = {
  persistClient: async (client) => {
    const db = await dbPromise;
    await db.put('cache', client, 'queries');
  },
  restoreClient: async () => {
    const db = await dbPromise;
    return db.get('cache', 'queries');
  },
  removeClient: async () => {
    const db = await dbPromise;
    await db.delete('cache', 'queries');
  }
};

export async function enqueueExpense(payload: PendingExpense['payload']) {
  const db = await dbPromise;
  const operationId = payload.operationId ?? crypto.randomUUID();
  await db.add('pending', {
    kind: 'expense',
    payload: { ...payload, operationId },
    createdAt: new Date().toISOString(),
    attempts: 0
  });
}

export async function enqueueMovement(payload: PendingMovement['payload']) {
  const db = await dbPromise;
  const operationId = payload.operationId ?? crypto.randomUUID();
  await db.add('pending', {
    kind: 'movement',
    payload: { ...payload, operationId },
    createdAt: new Date().toISOString(),
    attempts: 0
  });
}

export async function listPending(): Promise<PendingOperation[]> {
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
      if (item.kind === 'expense') await createExpense(item.payload);
      else await registerMovement(item.payload);
      if (item.id) await removePending(item.id);
      sent += 1;
    } catch (err) {
      failed += 1;
      if (item.id) await markFailed(item.id, err instanceof Error ? err.message : String(err));
    }
  }
  return { sent, failed };
}
