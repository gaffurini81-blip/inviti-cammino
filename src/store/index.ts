import { FirestoreEventStore } from './firestore.js';
import { SQLiteEventStore } from './sqlite.js';
import type { EventStore } from './types.js';

export function createEventStore(): EventStore {
  const backend = (process.env.STORAGE_BACKEND || '').toLowerCase();
  const isCloudRun = Boolean(process.env.K_SERVICE);

  if (backend === 'firestore' || (!backend && isCloudRun)) {
    const dbId = process.env.FIRESTORE_DATABASE_ID || undefined;
    console.log(
      `[store] Using Google Cloud Firestore${dbId ? ` (database: ${dbId})` : ' (default)'}`
    );
    return new FirestoreEventStore(dbId);
  }

  const sqlitePath = process.env.SQLITE_PATH || './data/inviti.sqlite';
  console.log(`[store] Using local SQLite (${sqlitePath})`);
  return new SQLiteEventStore(sqlitePath);
}
