import type { AdminPlatformMetrics, CleanupResult } from '../store/types.js';
import { escapeHtml, formatItalianShortDate, formatStorageBytes } from '../utils.js';
import { CROSS_ORNAMENT_SVG, renderLayout } from './layout.js';

export interface SuperAdminLoginOptions {
  baseUrl: string;
  error?: string;
}

export function renderSuperAdminLoginPage(opts: SuperAdminLoginOptions): string {
  const body = `
    <section class="parchment-card parchment-card--framed auth-card">
      <div class="invite-header">
        <div class="invite-banner-art" aria-hidden="true">
          ${CROSS_ORNAMENT_SVG}
        </div>
        <span class="eyebrow-tag">Accesso Riservato Titolare Piattaforma</span>
        <h1>Console Super Admin</h1>
        <p class="lead-text">
          Inserisci la chiave di amministrazione globale per monitorare il consumo di spazio Cloud Firestore,
          il numero di inviti per comunità e gestire la pulizia dei dati.
        </p>
      </div>

      ${
        opts.error
          ? `<div class="notice-box notice-box--error" id="superadmin-error" role="alert">
               ${escapeHtml(opts.error)}
             </div>`
          : ''
      }

      <form method="POST" action="/superadmin/login" class="form-grid" id="superadmin-login-form">
        <div class="field-group">
          <label class="field-label" for="sa-username">Utente Super Admin *</label>
          <input
            type="text"
            id="sa-username"
            name="username"
            required
            autocomplete="username"
            autocapitalize="none"
            placeholder="superadmin"
          >
        </div>

        <div class="field-group">
          <label class="field-label" for="sa-password">Password Super Admin *</label>
          <div class="password-input-wrap">
            <input
              type="password"
              id="sa-password"
              name="password"
              required
              autocomplete="current-password"
              placeholder="Password riservata"
            >
            <button
              type="button"
              class="password-toggle-btn"
              data-toggle-password="sa-password"
              aria-label="Mostra o nascondi password"
            >
              Mostra
            </button>
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-full" id="submit-superadmin-login">
          Accedi a Super Admin
        </button>
      </form>
    </section>
  `;

  return renderLayout(
    {
      title: 'Super Admin — Accesso Riservato',
      description: 'Accesso riservato Super Admin.',
      navMode: 'auth',
      noIndex: true,
    },
    body
  );
}

export interface SuperAdminDashboardOptions {
  baseUrl: string;
  metrics: AdminPlatformMetrics;
  cleanupResult?: CleanupResult | null;
}

export function renderSuperAdminDashboardPage(opts: SuperAdminDashboardOptions): string {
  const { metrics, cleanupResult } = opts;
  const usedPctRaw = (metrics.estimatedTotalBytes / metrics.freeTierQuotaBytes) * 100;
  const usedPctDisplay = usedPctRaw < 0.01 && metrics.estimatedTotalBytes > 0
    ? '< 0,01%'
    : `${usedPctRaw.toFixed(2)}%`;
  const barWidthPct = Math.min(100, Math.max(1.5, usedPctRaw));

  const usersCardsHtml =
    metrics.usersBreakdown.length === 0
      ? `<div class="notice-box" style="background: var(--bg-subtle); text-align:center; margin:0;">
           Nessun utente o invito presente nel database.
         </div>`
      : metrics.usersBreakdown
          .map(
            (u) => `
            <div class="rsvp-row admin-user-row">
              <div style="flex: 1; min-width: 0;">
                <div class="rsvp-row-header">
                  <span class="rsvp-guest-name">${escapeHtml(u.displayName)}</span>
                  <span class="status-badge ${
                    u.authProvider === 'google' ? 'status-badge--yes' : 'status-badge--maybe'
                  }">${escapeHtml(u.authProvider === 'google' ? 'Google' : 'Email')}</span>
                </div>
                <div class="rsvp-meta-sub" style="overflow-wrap: anywhere;">
                  ${escapeHtml(u.email)}${
              u.communityName ? ` · <strong>${escapeHtml(u.communityName)}</strong>` : ''
            }
                </div>
                <div class="rsvp-meta-sub">
                  Registrato: ${escapeHtml(formatItalianShortDate(u.createdAt))}
                </div>
              </div>

              <div class="admin-user-metrics">
                <div class="admin-metric-pill">
                  <strong>${u.eventsCount}</strong> inviti
                </div>
                <div class="admin-metric-pill">
                  <strong>${u.rsvpsCount}</strong> adesioni
                </div>
                <div class="admin-metric-pill">
                  <strong>${escapeHtml(formatStorageBytes(u.estimatedBytes))}</strong>
                </div>
                ${
                  u.olderThanSixMonthsCount > 0
                    ? `<div class="admin-metric-pill admin-metric-pill--warn">
                         ${u.olderThanSixMonthsCount} &gt; 6 mesi
                       </div>`
                    : ''
                }
              </div>
            </div>
          `
          )
          .join('');

  const body = `
    ${
      cleanupResult
        ? `<div class="notice-box notice-box--success" id="cleanup-result-banner" role="status">
             <strong>Pulizia completata!</strong> Eliminati <strong>${cleanupResult.deletedEvents}</strong> inviti
             e <strong>${cleanupResult.deletedRsvps}</strong> adesioni più vecchi di 6 mesi.
           </div>`
        : ''
    }

    <section class="parchment-card parchment-card--framed">
      <span class="eyebrow-tag">Console Riservata Super Admin</span>
      <h1>Stato Piattaforma &amp; Consumo Spazio</h1>
      <p class="lead-text" style="margin-bottom: 1rem;">
        Panoramica aggregata dell’utilizzo per utente/comunità. Per privacy, da qui sono visibili solo i conteggi e lo spazio occupato.
      </p>

      <div class="stats-strip">
        <div class="stat-tile">
          <div class="stat-number" id="sa-total-users">${metrics.totalUsers}</div>
          <div class="stat-caption">Utenti registrati</div>
        </div>
        <div class="stat-tile stat-tile--highlight">
          <div class="stat-number" id="sa-total-events">${metrics.totalEvents}</div>
          <div class="stat-caption">Inviti attivi</div>
        </div>
        <div class="stat-tile">
          <div class="stat-number" id="sa-total-rsvps">${metrics.totalRsvps}</div>
          <div class="stat-caption">Adesioni totali</div>
        </div>
        <div class="stat-tile">
          <div class="stat-number" id="sa-expired-events">${metrics.expiredEventsCount}</div>
          <div class="stat-caption">Inviti &gt; 6 mesi</div>
        </div>
      </div>

      <!-- Barra consumo spazio rispetto al piano gratuito 1 GiB di Cloud Firestore -->
      <div class="storage-meter-box">
        <div class="storage-meter-header">
          <span class="field-label">Consumo spazio stimato su Cloud Firestore</span>
          <span class="storage-meter-value" id="sa-storage-readout">
            ${escapeHtml(formatStorageBytes(metrics.estimatedTotalBytes))} / 1,00 GB (${usedPctDisplay})
          </span>
        </div>
        <div class="storage-progress-track" role="progressbar" aria-valuenow="${Math.round(
          usedPctRaw
        )}" aria-valuemin="0" aria-valuemax="100">
          <div class="storage-progress-fill" style="width: ${barWidthPct}%;"></div>
        </div>
        <p class="field-hint" style="margin-top: 0.45rem;">
          Piano Always Free Google Cloud Firestore: fino a <strong>1 GiB gratuito</strong> (~35.000 inviti completi).
        </p>
      </div>

      <!-- Pulizia On-Demand + Info pulizia periodica automatica ogni 6 mesi -->
      <div class="share-panel" style="margin-top: 1.15rem;">
        <div class="field-label">Pulizia Richieste più vecchie di 6 mesi (180 giorni)</div>
        <p class="field-hint" style="margin: 0.25rem 0 0.9rem;">
          La pulizia automatica periodica viene eseguita ogni 24 ore dal server (e tramite policy TTL nativa su Firestore) rimuovendo tutti gli inviti creati da oltre 6 mesi. Puoi anche avviarla manualmente in qualsiasi momento:
        </p>
        <form
          method="POST"
          action="/superadmin/cleanup"
          onsubmit="return confirm('Avviare ora la pulizia definitiva di tutti gli inviti e adesioni più vecchi di 6 mesi?');"
        >
          <button type="submit" class="btn btn-primary btn-full-mobile" id="run-ondemand-cleanup-btn">
            Avvia ora pulizia inviti &gt; 6 mesi (${metrics.expiredEventsCount} da rimuovere)
          </button>
        </form>
      </div>
    </section>

    <section class="parchment-card">
      <h2>Inviti e Spazio divisi per Utente</h2>
      <p class="field-hint" style="margin-bottom: 1rem;">
        Conteggio inviti, adesioni raccolte e peso stimato per ciascun responsabile registrato:
      </p>
      <div class="rsvp-list" id="sa-users-breakdown-list">
        ${usersCardsHtml}
      </div>
    </section>
  `;

  return renderLayout(
    {
      title: 'Console Super Admin — Inviti di Comunità',
      description: 'Statistiche piattaforma, consumo spazio e pulizia dati.',
      navMode: 'superadmin',
      noIndex: true,
    },
    body
  );
}
