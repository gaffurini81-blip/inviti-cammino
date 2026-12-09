import type { SessionPayload } from '../auth.js';
import {
  EVENT_CATEGORIES,
  type CreateEventInput,
  type EventWithSummary,
} from '../store/types.js';
import {
  buildWhatsAppInviteText,
  escapeHtml,
  formatEventDateRange,
  isEventActive,
} from '../utils.js';
import { CROSS_ORNAMENT_SVG, renderLayout, renderRetentionBanner } from './layout.js';

export interface HomePageOptions {
  baseUrl: string;
  session: SessionPayload;
  activeCount: number;
  totalCount: number;
  deletedNotice?: boolean;
}

export interface EventsListPageOptions {
  baseUrl: string;
  session: SessionPayload;
  myEvents: EventWithSummary[];
  filter: 'active' | 'all';
  deletedNotice?: boolean;
}

export interface NewEventPageOptions {
  baseUrl: string;
  session: SessionPayload;
  defaultCommunity?: string;
  error?: string;
  values?: Partial<CreateEventInput>;
}

/**
 * Campi essenziali del form evento (senza data/ora di fine né scadenza adesioni).
 */
export function renderEventFormFields(values?: Partial<CreateEventInput>): string {
  const v = values || {};
  const selectedCat = v.category || 'Convivenza';

  const categoryOptions = EVENT_CATEGORIES.map(
    (cat) =>
      `<option value="${escapeHtml(cat)}"${cat === selectedCat ? ' selected' : ''}>${escapeHtml(
        cat
      )}</option>`
  ).join('');

  return `
    <div class="form-row-2">
      <div class="field-group">
        <label class="field-label" for="event-title">Titolo dell’evento *</label>
        <input
          type="text"
          id="event-title"
          name="title"
          required
          maxlength="140"
          enterkeyhint="next"
          placeholder="es. Convivenza di Inizio Corso"
          value="${escapeHtml(v.title || '')}"
        >
      </div>

      <div class="field-group">
        <label class="field-label" for="event-category">Tipologia *</label>
        <select id="event-category" name="category">
          ${categoryOptions}
        </select>
      </div>
    </div>

    <div class="form-row-2">
      <div class="field-group">
        <label class="field-label" for="event-community">
          Comunità / Parrocchia <span class="field-optional">(opzionale)</span>
        </label>
        <input
          type="text"
          id="event-community"
          name="community"
          maxlength="140"
          enterkeyhint="next"
          placeholder="es. 2ª Comunità · Parrocchia San Giuseppe"
          value="${escapeHtml(v.community || '')}"
        >
      </div>

      <div class="field-group">
        <label class="field-label" for="event-date">Data e ora dell’evento *</label>
        <input
          type="datetime-local"
          id="event-date"
          name="eventDate"
          required
          value="${escapeHtml(v.eventDate || '')}"
        >
      </div>
    </div>

    <div class="form-row-2">
      <div class="field-group">
        <label class="field-label" for="event-location">Luogo *</label>
        <input
          type="text"
          id="event-location"
          name="location"
          required
          maxlength="180"
          enterkeyhint="next"
          placeholder="es. Casa di Spiritualità / Saletta Parrocchiale"
          value="${escapeHtml(v.location || '')}"
        >
      </div>

      <div class="field-group">
        <label class="field-label" for="event-location-url">
          Link Google Maps <span class="field-optional">(opzionale)</span>
        </label>
        <input
          type="url"
          id="event-location-url"
          name="locationUrl"
          maxlength="500"
          inputmode="url"
          placeholder="https://maps.google.com/..."
          value="${escapeHtml(v.locationUrl || '')}"
        >
      </div>
    </div>

    <div class="field-group">
      <label class="field-label" for="event-description">
        Messaggio d’invito / Programma <span class="field-optional">(opzionale)</span>
      </label>
      <textarea
        id="event-description"
        name="description"
        maxlength="2500"
        placeholder="Indicazioni su orari, lodi, pranzo/agape o cosa portare..."
      >${escapeHtml(v.description || '')}</textarea>
    </div>
  `;
}

/**
 * Bacheca principale essenziale con 2 grandi tasti:
 * 1) Gestisci inviti (/inviti)
 * 2) Crea nuovo invito (/nuovo)
 */
export function renderHomePage(opts: HomePageOptions): string {
  const { session, activeCount, totalCount } = opts;

  const activeSubtext =
    activeCount === 1
      ? '1 invito attivo al momento'
      : `${activeCount} inviti attivi${totalCount > activeCount ? ` (${totalCount} totali)` : ''}`;

  const body = `
    ${
      opts.deletedNotice
        ? `<div class="notice-box notice-box--success" id="event-deleted-notice">
             L’invito e le relative adesioni sono stati eliminati correttamente.
           </div>`
        : ''
    }

    <section class="parchment-card parchment-card--framed">
      <div class="invite-header">
        <div class="invite-banner-art" aria-hidden="true">
          ${CROSS_ORNAMENT_SVG}
        </div>
        <span class="eyebrow-tag">Bacheca Responsabile</span>
        <h1>La pace, ${escapeHtml(session.displayName)}</h1>
        <p class="field-hint">${escapeHtml(session.email)} · Spazio riservato alla tua comunità</p>
      </div>

      <div class="ornament-divider" aria-hidden="true">
        <span></span>
        <i>✦</i>
        <span></span>
      </div>

      <div class="dashboard-action-grid">
        <a href="/inviti" class="dashboard-action-btn dashboard-action-btn--secondary" id="btn-manage-invites">
          <span class="dashboard-action-btn__icon" aria-hidden="true">📋</span>
          <span class="dashboard-action-btn__title">Gestisci inviti</span>
          <span class="dashboard-action-btn__sub">${escapeHtml(activeSubtext)}</span>
        </a>

        <a href="/nuovo" class="dashboard-action-btn dashboard-action-btn--primary" id="btn-create-invite">
          <span class="dashboard-action-btn__icon" aria-hidden="true">✦</span>
          <span class="dashboard-action-btn__title">Crea nuovo invito</span>
          <span class="dashboard-action-btn__sub">Genera un nuovo link per WhatsApp</span>
        </a>
      </div>

      <div style="margin-top: 1.35rem;">
        ${renderRetentionBanner()}
      </div>
    </section>
  `;

  return renderLayout(
    {
      title: 'Bacheca Responsabili — Inviti di Comunità',
      description: 'Gestisci i tuoi inviti comunitari o crea un nuovo invito da condividere su WhatsApp.',
      canonicalUrl: `${opts.baseUrl}/`,
      ogImageUrl: `${opts.baseUrl}/og-banner.jpg`,
      navMode: 'organizer',
      session,
      noIndex: true,
    },
    body
  );
}

/**
 * Pagina dedicata /inviti con filtro:
 * - Solo attivi (default: fino a 2 giorni dopo la data dell'evento)
 * - Tutti
 */
export function renderEventsListPage(opts: EventsListPageOptions): string {
  const { session, myEvents, filter, baseUrl } = opts;

  const activeEvents = myEvents.filter((ev) => isEventActive(ev.eventDate));
  const displayedEvents = filter === 'all' ? myEvents : activeEvents;

  let listHtml = '';
  if (displayedEvents.length === 0) {
    if (filter === 'active' && myEvents.length > 0) {
      listHtml = `
        <div class="empty-state-box">
          <p style="margin:0 0 0.45rem; font-weight:600;">Nessun invito attivo al momento.</p>
          <p class="field-hint" style="margin-bottom:0.95rem;">
            Hai ${myEvents.length} ${
        myEvents.length === 1 ? 'invito concluso' : 'inviti conclusi'
      } (passati da oltre 2 giorni).
          </p>
          <div class="share-actions-row" style="justify-content:center;">
            <a href="/inviti?filtro=tutti" class="btn btn-secondary btn-sm" id="show-all-events-link">
              Mostra tutti gli inviti (${myEvents.length})
            </a>
            <a href="/nuovo" class="btn btn-primary btn-sm">
              + Crea nuovo invito
            </a>
          </div>
        </div>
      `;
    } else {
      listHtml = `
        <div class="empty-state-box">
          <p style="margin:0 0 0.45rem; font-weight:600;">Non hai ancora creato inviti con questo account.</p>
          <p class="field-hint" style="margin-bottom:0.95rem;">
            Crea il tuo primo invito per generare un link da inviare su WhatsApp.
          </p>
          <a href="/nuovo" class="btn btn-primary btn-sm">
            + Crea nuovo invito
          </a>
        </div>
      `;
    }
  } else {
    listHtml = displayedEvents
      .map((ev) => {
        const inviteUrl = `${baseUrl}/e/${encodeURIComponent(ev.id)}`;
        const waText = buildWhatsAppInviteText(ev, inviteUrl);
        const waUrl = `https://wa.me/?text=${encodeURIComponent(waText)}`;
        const active = isEventActive(ev.eventDate);

        return `
          <article class="event-summary-card">
            <div class="event-summary-card__main">
              <div class="rsvp-row-header">
                <span class="eyebrow-tag" style="margin:0; font-size:0.7rem; padding:0.18rem 0.55rem;">
                  ${escapeHtml(ev.category)}
                </span>
                ${
                  !active
                    ? `<span class="status-badge status-badge--archived">Concluso</span>`
                    : ''
                }
                <span class="status-badge status-badge--yes">
                  ${ev.stats.confirmedPeople} confermati
                </span>
                ${
                  ev.stats.maybePeople > 0
                    ? `<span class="status-badge status-badge--maybe">${ev.stats.maybePeople} in forse</span>`
                    : ''
                }
              </div>
              <h3 class="event-summary-card__title">${escapeHtml(ev.title)}</h3>
              <div class="rsvp-meta-sub">
                ${escapeHtml(formatEventDateRange(ev.eventDate, ev.eventEndDate))} · ${escapeHtml(
          ev.location
        )}
              </div>
            </div>

            <div class="event-summary-card__actions">
              <a href="/g/${encodeURIComponent(ev.manageToken)}" class="btn btn-primary btn-sm">
                Gestisci (${ev.stats.totalResponses})
              </a>
              <a
                href="${escapeHtml(waUrl)}"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-whatsapp btn-sm"
              >
                WhatsApp
              </a>
              <a href="/e/${encodeURIComponent(ev.id)}" target="_blank" class="btn btn-secondary btn-sm">
                Cartolina ↗
              </a>
            </div>
          </article>
        `;
      })
      .join('');
  }

  const body = `
    <div class="top-back-row">
      <a href="/" class="back-nav-link" id="back-to-dashboard-link">← Torna alla Bacheca</a>
    </div>

    ${
      opts.deletedNotice
        ? `<div class="notice-box notice-box--success" id="event-deleted-notice">
             L’invito e le relative adesioni sono stati eliminati correttamente.
           </div>`
        : ''
    }

    <section class="parchment-card parchment-card--framed" id="miei-inviti">
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.75rem; margin-bottom:0.85rem;">
        <div>
          <span class="eyebrow-tag" style="margin-bottom:0.3rem;">Gestione Inviti</span>
          <h1 style="margin:0;">I tuoi inviti</h1>
        </div>
        <a href="/nuovo" class="btn btn-primary btn-sm" id="list-create-new-btn">
          + Nuovo invito
        </a>
      </div>

      <!-- Filtro Solo attivi (default, <= +2gg) / Tutti -->
      <div class="events-filter-tabs" role="tablist" aria-label="Filtra inviti">
        <a
          href="/inviti"
          id="filter-active-events"
          class="events-filter-tab${filter === 'active' ? ' is-active' : ''}"
          role="tab"
          aria-selected="${filter === 'active' ? 'true' : 'false'}"
        >
          Solo attivi (${activeEvents.length})
        </a>
        <a
          href="/inviti?filtro=tutti"
          id="filter-all-events"
          class="events-filter-tab${filter === 'all' ? ' is-active' : ''}"
          role="tab"
          aria-selected="${filter === 'all' ? 'true' : 'false'}"
        >
          Tutti (${myEvents.length})
        </a>
      </div>

      <p class="field-hint" style="margin-bottom:1rem;">
        ${
          filter === 'active'
            ? 'Sono mostrati gli inviti futuri e quelli svolti negli ultimi 2 giorni.'
            : 'Sono mostrati tutti gli inviti degli ultimi 6 mesi (inclusi quelli conclusi).'
        }
      </p>

      <div class="rsvp-list" id="owner-events-list">
        ${listHtml}
      </div>
    </section>
  `;

  return renderLayout(
    {
      title: 'Gestisci Inviti — Inviti di Comunità',
      description: 'Elenco degli inviti attivi e passati della tua comunità.',
      canonicalUrl: `${opts.baseUrl}/inviti`,
      navMode: 'organizer',
      session,
      noIndex: true,
    },
    body
  );
}

/**
 * Pagina dedicata /nuovo per creare un nuovo invito
 */
export function renderNewEventPage(opts: NewEventPageOptions): string {
  const initialValues: Partial<CreateEventInput> = {
    community: opts.defaultCommunity || '',
    ...opts.values,
  };

  const body = `
    <div class="top-back-row">
      <a href="/" class="back-nav-link" id="back-to-dashboard-link">← Torna alla Bacheca</a>
    </div>

    <section id="crea-invito" class="parchment-card parchment-card--framed">
      <span class="eyebrow-tag">Nuovo Invito</span>
      <h1>Crea un nuovo invito</h1>
      <p class="lead-text" style="margin-bottom: 1.15rem;">
        Inserisci i dettagli dell’incontro: verrà generato un link dedicato pronto da inviare su WhatsApp.
      </p>

      ${
        opts.error
          ? `<div class="notice-box notice-box--error" id="create-event-error" role="alert">
               ${escapeHtml(opts.error)}
             </div>`
          : ''
      }

      <form method="POST" action="/events" class="form-grid" id="create-event-form">
        ${renderEventFormFields(initialValues)}

        <div style="margin-top: 0.35rem;">
          <button type="submit" class="btn btn-primary btn-full" id="submit-create-event">
            Genera invito e link WhatsApp
          </button>
        </div>
      </form>
    </section>
  `;

  return renderLayout(
    {
      title: 'Crea Nuovo Invito — Inviti di Comunità',
      description: 'Crea un nuovo invito comunitario e condividilo su WhatsApp.',
      canonicalUrl: `${opts.baseUrl}/nuovo`,
      navMode: 'organizer',
      session: opts.session,
      noIndex: true,
    },
    body
  );
}
