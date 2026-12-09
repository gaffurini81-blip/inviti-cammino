import type { EventRecord, RsvpRecord, RsvpStatus } from '../store/types.js';
import {
  buildWhatsAppInviteText,
  escapeHtml,
  formatEventDateRange,
  formatItalianShortDate,
  isDeadlinePassed,
  statusLabel,
} from '../utils.js';
import { CROSS_ORNAMENT_SVG, renderLayout } from './layout.js';

export interface InvitePageOptions {
  baseUrl: string;
  event: EventRecord;
  existingRsvp?: RsvpRecord | null;
  savedNotice?: boolean;
  editMode?: boolean;
  prefillName?: string;
  error?: string;
  formValues?: {
    guestName?: string;
    status?: RsvpStatus;
    companionsCount?: number;
    contact?: string;
    dietaryNotes?: string;
  };
}

export function renderInvitePage(opts: InvitePageOptions): string {
  const { event, baseUrl } = opts;
  const inviteUrl = `${baseUrl}/e/${encodeURIComponent(event.id)}`;
  const calendarUrl = `${baseUrl}/e/${encodeURIComponent(event.id)}/calendar.ics`;
  const waInviteText = buildWhatsAppInviteText(event, inviteUrl);
  const waShareUrl = `https://wa.me/?text=${encodeURIComponent(waInviteText)}`;

  const mapsLink =
    event.locationUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`;

  const deadlinePassed = isDeadlinePassed(event.rsvpDeadline);

  const currentRsvp = opts.existingRsvp || null;
  const showConfirmationCard = Boolean(currentRsvp && !opts.editMode && !opts.error);

  const defaultName =
    opts.formValues?.guestName ?? currentRsvp?.guestName ?? opts.prefillName ?? '';
  const defaultStatus: RsvpStatus = opts.formValues?.status ?? currentRsvp?.status ?? 'yes';
  const defaultCompanions =
    opts.formValues?.companionsCount ?? currentRsvp?.companionsCount ?? 0;
  const defaultContact = opts.formValues?.contact ?? currentRsvp?.contact ?? '';
  const defaultNotes = opts.formValues?.dietaryNotes ?? currentRsvp?.dietaryNotes ?? '';

  const dateRangeLabel = formatEventDateRange(event.eventDate, event.eventEndDate);
  const ogTitle = event.community
    ? `${event.title} — ${event.community}`
    : `${event.title} (${event.category})`;
  const ogDescription = `${dateRangeLabel} · ${event.location}. Tocca per aprire l’invito e confermare la tua presenza.`;

  let rsvpSectionHtml = '';

  if (showConfirmationCard && currentRsvp) {
    const totalPeople =
      currentRsvp.status === 'no' ? 0 : 1 + Math.max(0, currentRsvp.companionsCount);

    rsvpSectionHtml = `
      <section class="parchment-card" id="rsvp-confirmation-card">
        <div class="notice-box notice-box--success" style="margin-bottom: 1.1rem;">
          <strong>${
            opts.savedNotice ? 'Grazie! La tua risposta è stata registrata.' : 'La tua risposta per questo invito:'
          }</strong>
        </div>

        <div class="rsvp-row" style="margin-bottom: 1.15rem;">
          <div>
            <div class="rsvp-row-header">
              <span class="rsvp-guest-name">${escapeHtml(currentRsvp.guestName)}</span>
              <span class="status-badge status-badge--${escapeHtml(currentRsvp.status)}">
                ${escapeHtml(statusLabel(currentRsvp.status))}
              </span>
              ${
                totalPeople > 0
                  ? `<span class="people-count-tag">· ${totalPeople} ${
                      totalPeople === 1 ? 'persona' : 'persone'
                    }</span>`
                  : ''
              }
            </div>
            ${
              currentRsvp.dietaryNotes
                ? `<div class="rsvp-note-text">Note: ${escapeHtml(currentRsvp.dietaryNotes)}</div>`
                : ''
            }
            ${
              currentRsvp.contact
                ? `<div class="rsvp-meta-sub">Recapito: ${escapeHtml(currentRsvp.contact)}</div>`
                : ''
            }
          </div>
        </div>

        <div class="share-actions-row">
          <a href="/e/${encodeURIComponent(event.id)}?modifica=1#rsvp-section" class="btn btn-secondary" id="edit-my-rsvp-btn">
            Modifica la mia risposta
          </a>
          <a href="${escapeHtml(calendarUrl)}" class="btn btn-secondary" id="download-ics-after-rsvp">
            Salva nel calendario
          </a>
        </div>
      </section>
    `;
  } else {
    rsvpSectionHtml = `
      <section class="parchment-card" id="rsvp-section">
        <h2>${currentRsvp ? 'Modifica la tua adesione' : 'Conferma la tua presenza'}</h2>
        <p class="lead-text" style="margin-bottom: 1.15rem;">
          Compila i campi qui sotto per comunicare la tua partecipazione agli organizzatori.
        </p>

        ${
          deadlinePassed
            ? `<div class="notice-box notice-box--warning">
                 Nota: il termine indicato per le adesioni (${escapeHtml(
                   formatItalianShortDate(event.rsvpDeadline)
                 )}) è trascorso, ma puoi comunque inviare la tua comunicazione.
               </div>`
            : ''
        }

        ${
          opts.error
            ? `<div class="notice-box notice-box--error" id="rsvp-error-alert" role="alert">
                 ${escapeHtml(opts.error)}
               </div>`
            : ''
        }

        <form method="POST" action="/e/${encodeURIComponent(event.id)}/rsvp" class="form-grid" id="rsvp-form">
          ${
            currentRsvp
              ? `<input type="hidden" name="editToken" value="${escapeHtml(currentRsvp.editToken)}">`
              : ''
          }

          <div class="field-group">
            <span class="field-label">Parteciperai? *</span>
            <div class="rsvp-choice-grid" role="radiogroup" aria-label="Stato partecipazione">
              <label class="rsvp-choice-option">
                <input type="radio" name="status" id="status-yes" value="yes"${
                  defaultStatus === 'yes' ? ' checked' : ''
                }>
                <span class="rsvp-choice-label">
                  <span class="rsvp-choice-icon" aria-hidden="true">✓</span>
                  <span>Partecipo</span>
                </span>
              </label>

              <label class="rsvp-choice-option">
                <input type="radio" name="status" id="status-maybe" value="maybe"${
                  defaultStatus === 'maybe' ? ' checked' : ''
                }>
                <span class="rsvp-choice-label">
                  <span class="rsvp-choice-icon" aria-hidden="true">?</span>
                  <span>Forse</span>
                </span>
              </label>

              <label class="rsvp-choice-option">
                <input type="radio" name="status" id="status-no" value="no"${
                  defaultStatus === 'no' ? ' checked' : ''
                }>
                <span class="rsvp-choice-label">
                  <span class="rsvp-choice-icon" aria-hidden="true">✕</span>
                  <span>Non posso</span>
                </span>
              </label>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="rsvp-guest-name">Nome e Cognome (o Famiglia) *</label>
            <input
              type="text"
              id="rsvp-guest-name"
              name="guestName"
              required
              maxlength="120"
              autocomplete="name"
              enterkeyhint="next"
              placeholder="es. Marco e Lucia Rossi / Famiglia Bianchi"
              value="${escapeHtml(defaultName)}"
            >
          </div>

          <div class="field-group" id="companions-section">
            <label class="field-label" for="rsvp-companions">
              Accompagnatori oltre a te <span class="field-optional">(coniuge, figli, ospiti)</span>
            </label>
            <div class="stepper-box">
              <div class="stepper-controls">
                <button type="button" class="stepper-btn" id="stepper-dec" aria-label="Riduci accompagnatori">−</button>
                <input
                  type="number"
                  id="rsvp-companions"
                  name="companionsCount"
                  class="stepper-input"
                  min="0"
                  max="25"
                  inputmode="numeric"
                  pattern="[0-9]*"
                  value="${escapeHtml(defaultCompanions)}"
                >
                <button type="button" class="stepper-btn" id="stepper-inc" aria-label="Aumenta accompagnatori">+</button>
              </div>
              <span class="stepper-total-badge" id="party-total-badge">
                Totale: ${1 + Number(defaultCompanions)} ${1 + Number(defaultCompanions) === 1 ? 'persona' : 'persone'}
              </span>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="rsvp-dietary-notes">
              Note o esigenze alimentari <span class="field-optional">(opzionale)</span>
            </label>
            <textarea
              id="rsvp-dietary-notes"
              name="dietaryNotes"
              maxlength="600"
              placeholder="Intolleranze, celiachia, allergie, seggiolone bambini, necessità di passaggio in auto..."
            >${escapeHtml(defaultNotes)}</textarea>
            <div class="chip-suggestions" aria-label="Suggerimenti rapidi">
              <button type="button" class="chip-btn" data-Append-Note="Senza glutine / Celiachia">+ Senza glutine</button>
              <button type="button" class="chip-btn" data-Append-Note="Senza lattosio">+ Senza lattosio</button>
              <button type="button" class="chip-btn" data-Append-Note="Bambini piccoli">+ Bambini piccoli</button>
              <button type="button" class="chip-btn" data-Append-Note="Cerco passaggio in auto">+ Cerco passaggio</button>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="rsvp-contact">
              Telefono o Email <span class="field-optional">(opzionale, visibile solo ai responsabili)</span>
            </label>
            <input
              type="text"
              id="rsvp-contact"
              name="contact"
              maxlength="140"
              autocomplete="tel"
              enterkeyhint="send"
              placeholder="es. 333 1234567"
              value="${escapeHtml(defaultContact)}"
            >
          </div>

          <div style="margin-top: 0.35rem;">
            <button type="submit" class="btn btn-primary btn-full" id="submit-rsvp-btn">
              ${currentRsvp ? 'Salva modifiche adesione' : 'Invia adesione'}
            </button>
          </div>
        </form>
      </section>
    `;
  }

  const body = `
    <article class="parchment-card parchment-card--framed" id="invite-card">
      <div class="invite-header">
        <div class="invite-banner-art" aria-hidden="true">
          ${CROSS_ORNAMENT_SVG}
        </div>
        <span class="eyebrow-tag">${escapeHtml(event.category)}</span>
        <h1>${escapeHtml(event.title)}</h1>
        ${
          event.community
            ? `<p class="subtitle-community">${escapeHtml(event.community)}</p>`
            : ''
        }
      </div>

      <div class="ornament-divider" aria-hidden="true">
        <span></span>
        <i>✦</i>
        <span></span>
      </div>

      <div class="event-meta-list">
        <div class="event-meta-item">
          <div class="event-meta-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>
            </svg>
          </div>
          <div>
            <div class="event-meta-label">Quando</div>
            <div class="event-meta-value">${escapeHtml(dateRangeLabel)}</div>
          </div>
        </div>

        <div class="event-meta-item">
          <div class="event-meta-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
            </svg>
          </div>
          <div>
            <div class="event-meta-label">Dove</div>
            <div class="event-meta-value">${escapeHtml(event.location)}</div>
            <a href="${escapeHtml(mapsLink)}" target="_blank" rel="noopener noreferrer" class="inline-action-link" id="open-maps-link">
              Apri indicazioni su Maps ↗
            </a>
          </div>
        </div>

        ${
          event.rsvpDeadline
            ? `<div class="event-meta-item">
                 <div class="event-meta-icon" aria-hidden="true">
                   <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                     <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>
                   </svg>
                 </div>
                 <div>
                   <div class="event-meta-label">Conferma adesione entro</div>
                   <div class="event-meta-value">${escapeHtml(
                     formatItalianShortDate(event.rsvpDeadline)
                   )}</div>
                 </div>
               </div>`
            : ''
        }
      </div>

      ${
        event.description
          ? `<div class="event-description">${escapeHtml(event.description)}</div>`
          : ''
      }

      <div class="event-utility-bar no-print">
        <a href="${escapeHtml(calendarUrl)}" class="btn btn-secondary btn-sm" id="add-calendar-btn">
          + Aggiungi al Calendario
        </a>
        <a href="${escapeHtml(waShareUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" id="guest-wa-forward-btn">
          Inoltra su WhatsApp
        </a>
      </div>
    </article>

    ${rsvpSectionHtml}
  `;

  return renderLayout(
    {
      title: ogTitle,
      description: ogDescription,
      canonicalUrl: inviteUrl,
      ogImageUrl: `${baseUrl}/og-banner.jpg`,
      navMode: 'guest',
    },
    body
  );
}
