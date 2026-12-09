import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createEventStore } from './store/index.js';

const port = Number.parseInt(process.env.PORT || '8080', 10);
const publicBaseUrl = process.env.PUBLIC_BASE_URL?.trim() || undefined;
const sessionSecret = process.env.SESSION_SECRET?.trim() || undefined;
const superAdminUser = process.env.SUPER_ADMIN_USER?.trim() || undefined;
const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD?.trim() || undefined;
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || undefined;
const cronCleanupToken = process.env.CRON_CLEANUP_TOKEN?.trim() || undefined;

const store = createEventStore();

// Avvia una verifica iniziale di pulizia degli inviti più vecchi di 6 mesi all'avvio del processo
store
  .cleanupOldEvents()
  .then((res) => {
    if (res.deletedEvents > 0) {
      console.log(
        `[cleanup] Pulizia automatica 6 mesi: rimossi ${res.deletedEvents} inviti e ${res.deletedRsvps} adesioni.`
      );
    }
  })
  .catch((err) => {
    console.error('[cleanup] Avviso verifica pulizia iniziale:', err);
  });

const app = createApp({
  store,
  sessionSecret,
  superAdminUser,
  superAdminPassword,
  googleClientId,
  cronCleanupToken,
  publicBaseUrl,
});

serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`[inviti-cammino] Server attivo su http://localhost:${info.port}`);
  }
);
