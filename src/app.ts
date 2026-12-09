import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  SESSION_COOKIE_NAME,
  SUPER_ADMIN_COOKIE_NAME,
  hashPassword,
  signSessionToken,
  timingSafeStringMatch,
  verifyGoogleIdToken,
  verifyPassword,
  verifySessionToken,
  type SessionPayload,
} from './auth.js';
import type { CleanupResult, EventStore, RsvpStatus } from './store/types.js';
import {
  renderEventsListPage,
  renderHomePage,
  renderNewEventPage,
} from './templates/home.js';
import { renderInvitePage } from './templates/invite.js';
import { renderLoginPage } from './templates/login.js';
import { renderManagePage, renderNotFoundPage } from './templates/manage.js';
import {
  renderSuperAdminDashboardPage,
  renderSuperAdminLoginPage,
} from './templates/superadmin.js';
import { buildRsvpsExcel } from './excel.js';
import { buildIcsCalendar, buildRsvpsCsv, isEventActive } from './utils.js';
import {
  validateEventInput,
  validateRegistrationInput,
  validateRsvpInput,
} from './validation.js';

export interface AppConfig {
  store: EventStore;
  sessionSecret?: string;
  superAdminUser?: string;
  superAdminPassword?: string;
  googleClientId?: string;
  cronCleanupToken?: string;
  publicBaseUrl?: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const SESSION_TTL_30_DAYS_SEC = 60 * 60 * 24 * 30;
const SESSION_TTL_1_DAY_SEC = 60 * 60 * 24;

function resolveBaseUrl(c: Context, configuredBaseUrl?: string): string {
  if (configuredBaseUrl) {
    return configuredBaseUrl.replace(/\/+$/, '');
  }
  const forwardedProto = c.req.header('x-forwarded-proto');
  const forwardedHost = c.req.header('x-forwarded-host') || c.req.header('host');
  if (forwardedHost) {
    const proto = forwardedProto ? forwardedProto.split(',')[0].trim() : 'http';
    return `${proto}://${forwardedHost}`;
  }
  const u = new URL(c.req.url);
  return `${u.protocol}//${u.host}`;
}

function sanitizeNextUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed;
}

function rsvpCookieName(eventId: string): string {
  return `rsvp_${eventId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function createApp(config: AppConfig): Hono {
  const app = new Hono();
  const { store } = config;

  const sessionSecret =
    config.sessionSecret ||
    process.env.SESSION_SECRET ||
    'dev-cammino-secret-change-in-production';
  const superAdminUser = (
    config.superAdminUser ||
    process.env.SUPER_ADMIN_USER ||
    'superadmin'
  ).trim();
  const superAdminPassword =
    config.superAdminPassword || process.env.SUPER_ADMIN_PASSWORD || 'superadmin';
  const googleClientId = (
    config.googleClientId ||
    process.env.GOOGLE_CLIENT_ID ||
    ''
  ).trim();

  // Pulizia periodica automatica in background (throttled a 1 volta ogni 24 ore per istanza)
  let lastAutoCleanupMs = 0;
  const AUTO_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

  function triggerPeriodicCleanupIfDue(): void {
    const now = Date.now();
    if (now - lastAutoCleanupMs < AUTO_CLEANUP_INTERVAL_MS) return;
    lastAutoCleanupMs = now;
    store.cleanupOldEvents().catch((err) => {
      console.error('[cleanup] Errore pulizia periodica 6 mesi:', err);
    });
  }

  function getOrganizerSession(c: Context): SessionPayload | null {
    const raw = getCookie(c, SESSION_COOKIE_NAME);
    return verifySessionToken(raw, sessionSecret);
  }

  function getSuperAdminSession(c: Context): SessionPayload | null {
    const saRaw = getCookie(c, SUPER_ADMIN_COOKIE_NAME);
    const sa = verifySessionToken(saRaw, sessionSecret);
    if (sa && sa.isSuperAdmin) return sa;

    const org = getOrganizerSession(c);
    if (org && org.isSuperAdmin) return org;
    return null;
  }

  function issueOrganizerSessionCookie(
    c: Context,
    baseUrl: string,
    payload: Omit<SessionPayload, 'exp'>,
    remember30Days: boolean
  ): void {
    const maxAgeSec = remember30Days ? SESSION_TTL_30_DAYS_SEC : SESSION_TTL_1_DAY_SEC;
    const token = signSessionToken(
      {
        ...payload,
        exp: Date.now() + maxAgeSec * 1000,
      },
      sessionSecret
    );
    setCookie(c, SESSION_COOKIE_NAME, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
      secure: baseUrl.startsWith('https://'),
      maxAge: maxAgeSec,
    });
  }

  // Healthcheck for Google Cloud Run
  app.get('/healthz', (c) => c.json({ status: 'ok' }));

  // Endpoint opzionale per Google Cloud Scheduler (esecuzione cron periodica pulizia 6 mesi)
  app.post('/api/cron/cleanup', async (c) => {
    const expectedToken = config.cronCleanupToken || process.env.CRON_CLEANUP_TOKEN || '';
    const authHeader = c.req.header('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!expectedToken || !timingSafeStringMatch(bearer, expectedToken)) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    const result = await store.cleanupOldEvents();
    return c.json({ ok: true, ...result });
  });

  // Static assets (CSS, JS, PWA Manifest, Open Graph banner image)
  app.get('/styles.css', (c) => {
    const content = fs.readFileSync(path.join(PUBLIC_DIR, 'styles.css'), 'utf-8');
    return c.text(content, 200, {
      'Content-Type': 'text/css; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    });
  });

  app.get('/app.js', (c) => {
    const content = fs.readFileSync(path.join(PUBLIC_DIR, 'app.js'), 'utf-8');
    return c.text(content, 200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    });
  });

  app.get('/manifest.webmanifest', (c) => {
    const content = fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf-8');
    return c.text(content, 200, {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    });
  });

  app.get('/og-banner.jpg', (c) => {
    const buf = fs.readFileSync(path.join(PUBLIC_DIR, 'og-banner.jpg'));
    return c.body(buf, 200, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=86400',
    });
  });

  // ============================================================================
  // AUTENTICAZIONE RESPONSABILI DI COMUNITÀ (Multi-Utente con isolamento dati)
  // ============================================================================

  app.get('/login', (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const nextUrl = sanitizeNextUrl(c.req.query('next'));
    const session = getOrganizerSession(c);
    if (session) {
      return c.redirect(nextUrl, 303);
    }
    const mode = c.req.query('mode') === 'register' ? 'register' : 'login';
    return c.html(
      renderLoginPage({
        baseUrl,
        mode,
        nextUrl,
        googleClientId,
      })
    );
  });

  app.post('/login', async (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const body = await c.req.parseBody();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const nextUrl = sanitizeNextUrl(body.next);
    const remember = body.remember === '1' || body.remember === 'on';

    // Permette anche al Super Admin di entrare direttamente se inserisce le proprie credenziali
    if (
      timingSafeStringMatch(email, superAdminUser.toLowerCase()) &&
      timingSafeStringMatch(password, superAdminPassword)
    ) {
      issueOrganizerSessionCookie(
        c,
        baseUrl,
        {
          userId: 'superadmin',
          email: superAdminUser,
          displayName: 'Super Admin',
          isSuperAdmin: true,
        },
        remember
      );
      return c.redirect(nextUrl === '/' ? '/superadmin' : nextUrl, 303);
    }

    const user = email ? await store.getUserByEmail(email) : null;
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      return c.html(
        renderLoginPage({
          baseUrl,
          mode: 'login',
          nextUrl,
          googleClientId,
          error: 'Email o password non corretti. Se è la prima volta, tocca "Nuovo Account".',
          prefill: { email },
        }),
        401
      );
    }

    await store.touchUserLogin(user.id);
    const isSa = timingSafeStringMatch(user.email, superAdminUser.toLowerCase());
    issueOrganizerSessionCookie(
      c,
      baseUrl,
      {
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        isSuperAdmin: isSa,
      },
      remember
    );

    triggerPeriodicCleanupIfDue();
    return c.redirect(nextUrl, 303);
  });

  // Registrazione libera nuovi responsabili / comunità
  app.post('/register', async (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const body = await c.req.parseBody();
    const nextUrl = sanitizeNextUrl(body.next);

    const validation = validateRegistrationInput(body as Record<string, unknown>);
    if (!validation.ok || !validation.data) {
      return c.html(
        renderLoginPage({
          baseUrl,
          mode: 'register',
          nextUrl,
          googleClientId,
          error: validation.error,
          prefill: {
            email: String(body.email || ''),
            displayName: String(body.displayName || ''),
            communityName: String(body.communityName || ''),
          },
        }),
        400
      );
    }

    const existing = await store.getUserByEmail(validation.data.email);
    if (existing) {
      return c.html(
        renderLoginPage({
          baseUrl,
          mode: 'register',
          nextUrl,
          googleClientId,
          error: 'Esiste già un account con questa email. Vai su "Accedi" per entrare.',
          prefill: {
            email: validation.data.email,
            displayName: validation.data.displayName,
            communityName: validation.data.communityName,
          },
        }),
        409
      );
    }

    const created = await store.createLocalUser({
      email: validation.data.email,
      displayName: validation.data.displayName,
      communityName: validation.data.communityName,
      passwordHash: hashPassword(validation.data.password),
    });

    issueOrganizerSessionCookie(
      c,
      baseUrl,
      {
        userId: created.id,
        email: created.email,
        displayName: created.displayName,
        isSuperAdmin: false,
      },
      true
    );

    triggerPeriodicCleanupIfDue();
    return c.redirect(nextUrl, 303);
  });

  // Callback "Accedi con Google" (Google Identity Services)
  app.post('/auth/google', async (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const nextUrl = sanitizeNextUrl(c.req.query('next'));
    const body = await c.req.parseBody();
    const credential = String(body.credential || '');

    const googleUser = await verifyGoogleIdToken(credential, googleClientId);
    if (!googleUser) {
      return c.html(
        renderLoginPage({
          baseUrl,
          mode: 'login',
          nextUrl,
          googleClientId,
          error: 'Autenticazione Google non riuscita. Riprova o accedi con email.',
        }),
        401
      );
    }

    const user = await store.upsertGoogleUser({
      email: googleUser.email,
      displayName: googleUser.name,
    });

    const isSa = timingSafeStringMatch(user.email, superAdminUser.toLowerCase());
    issueOrganizerSessionCookie(
      c,
      baseUrl,
      {
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        isSuperAdmin: isSa,
      },
      true
    );

    triggerPeriodicCleanupIfDue();
    return c.redirect(nextUrl, 303);
  });

  app.post('/logout', (c) => {
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
    return c.redirect('/login', 303);
  });

  // ============================================================================
  // CONSOLE RISERVATA SUPER ADMIN (Conteggi per Utente, Spazio & Pulizia 6 Mesi)
  // ============================================================================

  app.get('/superadmin/login', (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    if (getSuperAdminSession(c)) {
      return c.redirect('/superadmin', 303);
    }
    return c.html(renderSuperAdminLoginPage({ baseUrl }));
  });

  app.post('/superadmin/login', async (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const body = await c.req.parseBody();
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    const validUser = timingSafeStringMatch(username.toLowerCase(), superAdminUser.toLowerCase());
    const validPass = timingSafeStringMatch(password, superAdminPassword);

    if (!validUser || !validPass) {
      return c.html(
        renderSuperAdminLoginPage({
          baseUrl,
          error: 'Credenziali Super Admin non valide.',
        }),
        401
      );
    }

    const token = signSessionToken(
      {
        userId: 'superadmin',
        email: superAdminUser,
        displayName: 'Super Admin',
        isSuperAdmin: true,
        exp: Date.now() + SESSION_TTL_1_DAY_SEC * 7 * 1000,
      },
      sessionSecret
    );

    setCookie(c, SUPER_ADMIN_COOKIE_NAME, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
      secure: baseUrl.startsWith('https://'),
      maxAge: SESSION_TTL_1_DAY_SEC * 7,
    });

    return c.redirect('/superadmin', 303);
  });

  app.post('/superadmin/logout', (c) => {
    deleteCookie(c, SUPER_ADMIN_COOKIE_NAME, { path: '/' });
    return c.redirect('/superadmin/login', 303);
  });

  app.get('/superadmin', async (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const sa = getSuperAdminSession(c);
    if (!sa) {
      return c.redirect('/superadmin/login', 303);
    }

    const metrics = await store.getAdminMetrics();
    let cleanupResult: CleanupResult | null = null;
    if (c.req.query('pulizia') === '1') {
      cleanupResult = {
        deletedEvents: Number.parseInt(c.req.query('ev') || '0', 10) || 0,
        deletedRsvps: Number.parseInt(c.req.query('rs') || '0', 10) || 0,
        cutoffIso: '',
      };
    }

    return c.html(
      renderSuperAdminDashboardPage({
        baseUrl,
        metrics,
        cleanupResult,
      })
    );
  });

  app.post('/superadmin/cleanup', async (c) => {
    const sa = getSuperAdminSession(c);
    if (!sa) {
      return c.redirect('/superadmin/login', 303);
    }
    const res = await store.cleanupOldEvents();
    return c.redirect(
      `/superadmin?pulizia=1&ev=${res.deletedEvents}&rs=${res.deletedRsvps}`,
      303
    );
  });

  // ============================================================================
  // BACHECA RESPONSABILE PROTETTA DA LOGIN (vede SOLO i propri inviti)
  // ============================================================================

  app.get('/', async (c) => {
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect('/login', 303);
    }

    triggerPeriodicCleanupIfDue();

    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const deletedNotice = c.req.query('eliminato') === '1';
    const myEvents = await store.listEventsByOwner(session.userId);
    const activeCount = myEvents.filter((ev) => isEventActive(ev.eventDate)).length;

    return c.html(
      renderHomePage({
        baseUrl,
        session,
        activeCount,
        totalCount: myEvents.length,
        deletedNotice,
      })
    );
  });

  // Pagina dedicata Gestisci Inviti con filtro Solo attivi (default) / Tutti
  app.get('/inviti', async (c) => {
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect('/login?next=/inviti', 303);
    }

    triggerPeriodicCleanupIfDue();

    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const filter = c.req.query('filtro') === 'tutti' ? 'all' : 'active';
    const deletedNotice = c.req.query('eliminato') === '1';
    const myEvents = await store.listEventsByOwner(session.userId);

    return c.html(
      renderEventsListPage({
        baseUrl,
        session,
        myEvents,
        filter,
        deletedNotice,
      })
    );
  });

  // Pagina dedicata Crea Nuovo Invito
  app.get('/nuovo', async (c) => {
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect('/login?next=/nuovo', 303);
    }

    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const userRecord = await store.getUserById(session.userId);

    return c.html(
      renderNewEventPage({
        baseUrl,
        session,
        defaultCommunity: userRecord?.communityName || '',
      })
    );
  });

  // Creazione nuovo invito associato a session.userId
  app.post('/events', async (c) => {
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect('/login?next=/nuovo', 303);
    }

    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const body = await c.req.parseBody();

    const validation = validateEventInput(body as Record<string, unknown>);
    if (!validation.ok || !validation.data) {
      return c.html(
        renderNewEventPage({
          baseUrl,
          session,
          error: validation.error,
          values: {
            title: String(body.title || ''),
            category: String(body.category || ''),
            community: String(body.community || ''),
            eventDate: String(body.eventDate || ''),
            location: String(body.location || ''),
            locationUrl: String(body.locationUrl || ''),
            description: String(body.description || ''),
          },
        }),
        400
      );
    }

    const created = await store.createEvent(validation.data, {
      ownerId: session.userId,
      ownerEmail: session.email,
    });
    return c.redirect(`/g/${encodeURIComponent(created.manageToken)}?creato=1`, 303);
  });

  // ============================================================================
  // ROTTE PUBBLICHE INVITATI (Zero login, accesso immediato da WhatsApp)
  // ============================================================================

  app.get('/e/:slug', async (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const slug = c.req.param('slug');
    const event = await store.getEventBySlug(slug);

    if (!event) {
      return c.html(renderNotFoundPage(baseUrl), 404);
    }

    const cookieToken = getCookie(c, rsvpCookieName(event.id));
    const existingRsvp = cookieToken
      ? await store.getRsvpByEditToken(event.id, cookieToken)
      : null;

    const savedNotice = c.req.query('confermato') === '1';
    const editMode = c.req.query('modifica') === '1';
    const prefillName = (c.req.query('n') || '').trim().slice(0, 120);

    return c.html(
      renderInvitePage({
        baseUrl,
        event,
        existingRsvp,
        savedNotice,
        editMode,
        prefillName,
      })
    );
  });

  app.get('/e/:slug/calendar.ics', async (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const slug = c.req.param('slug');
    const event = await store.getEventBySlug(slug);
    if (!event) {
      return c.text('Evento non trovato', 404);
    }
    const inviteUrl = `${baseUrl}/e/${encodeURIComponent(event.id)}`;
    const ics = buildIcsCalendar(event, inviteUrl);
    return c.text(ics, 200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${event.id}.ics"`,
    });
  });

  app.post('/e/:slug/rsvp', async (c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const slug = c.req.param('slug');
    const event = await store.getEventBySlug(slug);

    if (!event) {
      return c.html(renderNotFoundPage(baseUrl), 404);
    }

    const body = await c.req.parseBody();
    const cookieToken = getCookie(c, rsvpCookieName(event.id));
    const rawWithToken: Record<string, unknown> = {
      ...body,
      editToken: body.editToken || cookieToken || '',
    };

    const validation = validateRsvpInput(event.id, rawWithToken);
    if (!validation.ok || !validation.data) {
      const existingRsvp = cookieToken
        ? await store.getRsvpByEditToken(event.id, cookieToken)
        : null;
      return c.html(
        renderInvitePage({
          baseUrl,
          event,
          existingRsvp,
          editMode: true,
          error: validation.error,
          formValues: {
            guestName: String(body.guestName || ''),
            status: (String(body.status || 'yes') as RsvpStatus),
            companionsCount: Number.parseInt(String(body.companionsCount || '0'), 10) || 0,
            contact: String(body.contact || ''),
            dietaryNotes: String(body.dietaryNotes || ''),
          },
        }),
        400
      );
    }

    const saved = await store.upsertRsvp(validation.data);

    const isHttps = baseUrl.startsWith('https://');
    setCookie(c, rsvpCookieName(event.id), saved.editToken, {
      path: `/e/${event.id}`,
      httpOnly: true,
      sameSite: 'Lax',
      secure: isHttps,
      maxAge: 60 * 60 * 24 * 180,
    });

    return c.redirect(`/e/${encodeURIComponent(event.id)}?confermato=1#rsvp-confirmation-card`, 303);
  });

  // ============================================================================
  // GESTIONE SINGOLO INVITO PROTETTA DA LOGIN E ISOLAMENTO PROPRIETARIO
  // ============================================================================

  function canAccessEvent(session: SessionPayload, ownerId: string): boolean {
    if (session.isSuperAdmin) return true;
    if (ownerId === 'legacy') return true;
    return session.userId === ownerId;
  }

  app.get('/g/:token', async (c) => {
    const token = c.req.param('token');
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect(`/login?next=${encodeURIComponent(`/g/${token}`)}`, 303);
    }

    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const event = await store.getEventByManageToken(token);

    if (!event || !canAccessEvent(session, event.ownerId)) {
      return c.html(
        renderNotFoundPage(
          baseUrl,
          'Questo invito appartiene a un altro account oppure è stato eliminato.'
        ),
        event ? 403 : 404
      );
    }

    const rsvps = await store.listRsvps(event.id);
    return c.html(
      renderManagePage({
        baseUrl,
        session,
        event,
        rsvps,
        createdNotice: c.req.query('creato') === '1',
        updatedNotice: c.req.query('aggiornato') === '1',
        rsvpDeletedNotice: c.req.query('rimosso') === '1',
      })
    );
  });

  app.get('/g/:token/export.xlsx', async (c) => {
    const token = c.req.param('token');
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect(`/login?next=${encodeURIComponent(`/g/${token}`)}`, 303);
    }

    const event = await store.getEventByManageToken(token);
    if (!event || !canAccessEvent(session, event.ownerId)) {
      return c.text('Non autorizzato o non trovato', event ? 403 : 404);
    }
    const rsvps = await store.listRsvps(event.id);
    const buffer = await buildRsvpsExcel(event, rsvps);
    return c.body(new Uint8Array(buffer), 200, {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="adesioni-${event.id}.xlsx"`,
    });
  });

  app.get('/g/:token/export.csv', async (c) => {
    const token = c.req.param('token');
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect(`/login?next=${encodeURIComponent(`/g/${token}`)}`, 303);
    }

    const event = await store.getEventByManageToken(token);
    if (!event || !canAccessEvent(session, event.ownerId)) {
      return c.text('Non autorizzato o non trovato', event ? 403 : 404);
    }
    const rsvps = await store.listRsvps(event.id);
    const csv = buildRsvpsCsv(rsvps);
    return c.text(csv, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="adesioni-${event.id}.csv"`,
    });
  });

  app.post('/g/:token/update', async (c) => {
    const token = c.req.param('token');
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect(`/login?next=${encodeURIComponent(`/g/${token}`)}`, 303);
    }

    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const event = await store.getEventByManageToken(token);
    if (!event || !canAccessEvent(session, event.ownerId)) {
      return c.html(renderNotFoundPage(baseUrl), event ? 403 : 404);
    }

    const body = await c.req.parseBody();
    const validation = validateEventInput(body as Record<string, unknown>);
    if (!validation.ok || !validation.data) {
      const rsvps = await store.listRsvps(event.id);
      return c.html(
        renderManagePage({
          baseUrl,
          session,
          event,
          rsvps,
          error: validation.error,
        }),
        400
      );
    }

    await store.updateEvent(token, validation.data);
    return c.redirect(`/g/${encodeURIComponent(token)}?aggiornato=1`, 303);
  });

  app.post('/g/:token/rsvps/:rsvpId/delete', async (c) => {
    const token = c.req.param('token');
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect(`/login?next=${encodeURIComponent(`/g/${token}`)}`, 303);
    }

    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const rsvpId = c.req.param('rsvpId');
    const event = await store.getEventByManageToken(token);
    if (!event || !canAccessEvent(session, event.ownerId)) {
      return c.html(renderNotFoundPage(baseUrl), event ? 403 : 404);
    }

    await store.deleteRsvp(event.id, rsvpId);
    return c.redirect(`/g/${encodeURIComponent(token)}?rimosso=1#rsvp-guest-list`, 303);
  });

  app.post('/g/:token/delete', async (c) => {
    const token = c.req.param('token');
    const session = getOrganizerSession(c);
    if (!session) {
      return c.redirect(`/login?next=${encodeURIComponent(`/g/${token}`)}`, 303);
    }

    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const event = await store.getEventByManageToken(token);
    if (!event || !canAccessEvent(session, event.ownerId)) {
      return c.html(renderNotFoundPage(baseUrl), event ? 403 : 404);
    }

    await store.deleteEvent(token);
    return c.redirect('/?eliminato=1', 303);
  });

  app.notFound((c) => {
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    return c.html(renderNotFoundPage(baseUrl), 404);
  });

  app.onError((err, c) => {
    console.error('[app-error]', c.req.method, c.req.path, err);
    const baseUrl = resolveBaseUrl(c, config.publicBaseUrl);
    const msg = err instanceof Error ? err.message : String(err);
    let hint = 'Si è verificato un errore interno del server. Riprova tra qualche istante.';
    if (/PERMISSION_DENIED|Missing or insufficient permissions/i.test(msg)) {
      hint =
        'Errore permessi Cloud Firestore (PERMISSION_DENIED): assegna il ruolo "Utente Cloud Datastore" (roles/datastore.user) al service account di Cloud Run nella sezione IAM di Google Cloud.';
    } else if (/NOT_FOUND|does not exist/i.test(msg)) {
      hint =
        'Database Cloud Firestore non trovato (NOT_FOUND): verifica che il database "(default)" esista nello stesso progetto Google Cloud di Cloud Run.';
    }
    return c.html(renderNotFoundPage(baseUrl, hint), 500);
  });

  return app;
}
