import type { SessionPayload } from '../auth.js';
import {
  EVENT_CATEGORIES,
  type CreateEventInput,
  type EventWithSummary,
} from '../store/types.js';
import { buildWhatsAppInviteText, escapeHtml, formatEventDateRange } from '../utils.js';
import { renderLayout, renderRetentionBanner } from './layout.js';

export interface HomePageOptions {
  baseUrl: string;
  session: SessionPayload;
  myEvents: EventWithSummary[];
  defaultCommunity?: string;
  error?: string;
  deletedNotice?: boolean;
  values?: Partial<CreateEventInput>;
}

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

    <div class="form-row-2">
      <div class="field-group">
        <label class="field-label" for="event-date">Data e ora di inizio *</label>
        <input
          type="datetime-local"
          id="event-date"
          name="eventDate"
          required
          value="${escapeHtml(v.eventDate || '')}"
        >
      </div>

      <div class="field-group">
        <label class="field-label" for="event-end-date">
          Data e ora di fine <span class="field-optional">(opzionale)</span>
        </label>
        <input
          type="datetime-local"
          id="event-end-date"
          name="eventEndDate"
          value="${escapeHtml(v.eventEndDate || '')}"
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

    <div class="field-group">
      <label class="field-label" for="event-deadline">
        Scadenza conferma adesioni <span class="field-optional">(opzionale)</span>
      </label>
      <input
        type="date"
        id="event-deadline"
        name="rsvpDeadline"
        value="${escapeHtml(v.rsvpDeadline || '')}"
      >
      <p class="field-hint">Utile per comunicare entro quando prenotare struttura o pasti.</p>
    </div>
  `;
}

export function renderHomePage(opts: HomePageOptions): string {
  const { session, myEvents, baseUrl } = opts;

  const eventsListHtml =
    myEvents.length === 0
      ? `<div class="empty-state-box">
           <p style="margin:0 0 0.35rem; font-weight:600;">Non hai ancora creato inviti con questo account.</p>
           <p class="field-hint">Compila il modulo qui sotto per generare il tuo primo invito da condividere su WhatsApp.</p>
         </div>`
      : myEvents
          .map((ev) => {
            const inviteUrl = `${baseUrl}/e/${encodeURIComponent(ev.id)}`;
            const waText = buildWhatsAppInviteText(ev, inviteUrl);
            const waUrl = `https://wa.me/?text=${encodeURIComponent(waText)}`;

            return `
              <article class="event-summary-card">
                <div class="event-summary-card__main">
                  <div class="rsvp-row-header">
                    <span class="eyebrow-tag" style="margin:0; font-size:0.7rem; padding:0.18rem 0.55rem;">
                      ${escapeHtml(ev.category)}
                    </span>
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

  const initialValues: Partial<CreateEventInput> = {
    community: opts.defaultCommunity || '',
    ...opts.values,
  };

  const body = `
    ${
      opts.deletedNotice
        ? `<div class="notice-box notice-box--success" id="event-deleted-notice">
             L’invito e le relative adesioni sono stati eliminati correttamente.
           </div>`
        : ''
    }

    <!-- Intestazione Bacheca Responsabile -->
    <section class="parchment-card parchment-card--framed">
      <div class="dashboard-welcome">
        <div>
          <span class="eyebrow-tag" style="margin-bottom:0.35rem;">Bacheca Responsabile</span>
          <h1 style="margin-bottom:0.25rem;">La pace, ${escapeHtml(session.displayName)}</h1>
          <p class="field-hint">${escapeHtml(session.email)} · Spazio riservato ai tuoi inviti</p>
        </div>
        <a href="#crea-invito" class="btn btn-primary btn-full-mobile">
          + Crea nuovo invito
        </a>
      </div>

      <div style="margin-top: 1.1rem;">
        ${renderRetentionBanner()}
      </div>
    </section>

    <!-- Elenco Inviti creati da questo Utente (isolati per ownerId) -->
    <section class="parchment-card" id="miei-inviti">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; margin-bottom:0.9rem;">
        <h2 style="margin:0;">I tuoi inviti (${myEvents.length})</h2>
      </div>
      <div class="rsvp-list" id="owner-events-list">
        ${eventsListHtml}
      </div>
    </section>

    <!-- Modulo Creazione Nuovo Invito -->
    <section id="crea-invito" class="parchment-card">
      <h2>Crea un nuovo invito</h2>
      <p class="lead-text" style="margin-bottom: 1.15rem;">
        Ogni evento genera un link nuovo ed esclusivo da inviare su WhatsApp senza che i fratelli debbano installare app.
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
      title: 'Bacheca Responsabili — Inviti di Comunità',
      description: 'Gestisci i tuoi inviti comunitari e raccogli le adesioni su WhatsApp.',
      canonicalUrl: `${opts.baseUrl}/`,
      ogImageUrl: `${opts.baseUrl}/og-banner.jpg`,
      navMode: 'organizer',
      session,
      noIndex: true,
    },
    body
  );
}
