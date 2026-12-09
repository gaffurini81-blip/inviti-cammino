import type { SessionPayload } from '../auth.js';
import type { EventRecord, RsvpRecord } from '../store/types.js';
import {
  buildWhatsAppInviteText,
  buildWhatsAppSummaryText,
  computeEventStats,
  escapeHtml,
  formatEventDateRange,
  formatItalianShortDate,
  statusLabel,
} from '../utils.js';
import { renderEventFormFields } from './home.js';
import { renderLayout, renderRetentionBanner } from './layout.js';

export interface ManagePageOptions {
  baseUrl: string;
  session?: SessionPayload | null;
  event: EventRecord;
  rsvps: RsvpRecord[];
  createdNotice?: boolean;
  updatedNotice?: boolean;
  rsvpDeletedNotice?: boolean;
  error?: string;
}

export function renderManagePage(opts: ManagePageOptions): string {
  const { event, rsvps, baseUrl } = opts;
  const inviteUrl = `${baseUrl}/e/${encodeURIComponent(event.id)}`;
  const manageUrl = `${baseUrl}/g/${encodeURIComponent(event.manageToken)}`;
  const excelUrl = `/g/${encodeURIComponent(event.manageToken)}/export.xlsx`;

  const stats = computeEventStats(rsvps);
  const waInviteText = buildWhatsAppInviteText(event, inviteUrl);
  const waShareUrl = `https://wa.me/?text=${encodeURIComponent(waInviteText)}`;
  const waSummaryText = buildWhatsAppSummaryText(event, rsvps, stats);

  const dateLabel = formatEventDateRange(event.eventDate, event.eventEndDate);

  const rsvpRowsHtml =
    rsvps.length === 0
      ? `<div class="notice-box" style="background: var(--bg-subtle); border: 1px dashed var(--border-soft); text-align: center; margin-bottom: 0;">
           Non ci sono ancora adesioni registrate. Condividi il link dell’invito su WhatsApp per iniziare a riceverle!
         </div>`
      : rsvps
          .map((r) => {
            const totalPeople = r.status === 'no' ? 0 : 1 + Math.max(0, r.companionsCount);
            const hasNote = r.dietaryNotes.trim().length > 0 ? '1' : '0';

            return `
              <div
                class="rsvp-row"
                data-rsvp-status="${escapeHtml(r.status)}"
                data-rsvp-name="${escapeHtml(r.guestName)}"
                data-rsvp-has-note="${hasNote}"
              >
                <div style="flex: 1; min-width: 0;">
                  <div class="rsvp-row-header">
                    <span class="rsvp-guest-name">${escapeHtml(r.guestName)}</span>
                    <span class="status-badge status-badge--${escapeHtml(r.status)}">
                      ${escapeHtml(statusLabel(r.status))}
                    </span>
                    ${
                      totalPeople > 0
                        ? `<span class="people-count-tag">
                             · ${totalPeople} ${totalPeople === 1 ? 'persona' : 'persone'}${
                            r.companionsCount > 0 ? ` (1 + ${r.companionsCount})` : ''
                          }
                           </span>`
                        : ''
                    }
                  </div>
                  ${
                    r.dietaryNotes
                      ? `<div class="rsvp-note-text">Note: ${escapeHtml(r.dietaryNotes)}</div>`
                      : ''
                  }
                  ${
                    r.contact
                      ? `<div class="rsvp-meta-sub">Recapito: ${escapeHtml(r.contact)}</div>`
                      : ''
                  }
                </div>

                <form
                  method="POST"
                  action="/g/${encodeURIComponent(event.manageToken)}/rsvps/${encodeURIComponent(
              r.id
            )}/delete"
                  class="no-print"
                  onsubmit="return confirm('Rimuovere questa adesione dall’elenco?');"
                >
                  <button
                    type="submit"
                    class="btn btn-secondary btn-sm"
                    title="Rimuovi adesione"
                    aria-label="Rimuovi adesione di ${escapeHtml(r.guestName)}"
                  >
                    ✕
                  </button>
                </form>
              </div>
            `;
          })
          .join('');

  const body = `
    <div
      id="organizer-event-meta"
      hidden
      data-event-id="${escapeHtml(event.id)}"
      data-event-title="${escapeHtml(event.title)}"
      data-event-date="${escapeHtml(dateLabel)}"
      data-manage-url="/g/${escapeHtml(event.manageToken)}"
      data-invite-url="/e/${escapeHtml(event.id)}"
    ></div>

    ${
      opts.createdNotice
        ? `<div class="notice-box notice-box--success" id="created-success-banner">
             <strong>Invito creato con successo!</strong> Invia il link pubblico su WhatsApp ai fratelli
             e conserva il link riservato di questa pagina per seguire le adesioni.
           </div>`
        : ''
    }
    ${
      opts.updatedNotice
        ? `<div class="notice-box notice-box--success" id="updated-success-banner">
             Dettagli dell’invito aggiornati correttamente.
           </div>`
        : ''
    }
    ${
      opts.rsvpDeletedNotice
        ? `<div class="notice-box notice-box--success">
             Adesione rimossa dall’elenco.
           </div>`
        : ''
    }
    ${
      opts.error
        ? `<div class="notice-box notice-box--error" role="alert">
             ${escapeHtml(opts.error)}
           </div>`
        : ''
    }

    <section class="parchment-card parchment-card--framed">
      <span class="eyebrow-tag">Gestione Responsabili · ${escapeHtml(event.category)}</span>
      <h1>${escapeHtml(event.title)}</h1>
      ${
        event.community
          ? `<p class="subtitle-community">${escapeHtml(event.community)}</p>`
          : ''
      }
      <p class="lead-text" style="margin-bottom: 0.9rem;">
        ${escapeHtml(dateLabel)} · <strong>${escapeHtml(event.location)}</strong>
      </p>

      <!-- Share Panel for WhatsApp & Multi-Channel -->
      <div class="share-panel no-print">
        <div class="field-label">1. Link d’invito da inviare ai fratelli / invitati</div>
        <div class="copy-url-row">
          <input
            type="text"
            id="public-invite-url"
            readonly
            value="${escapeHtml(inviteUrl)}"
            aria-label="Link pubblico invito"
          >
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            id="copy-invite-url-btn"
            data-copy-target="public-invite-url"
            data-copy-msg="Link invito copiato!"
          >
            Copia link
          </button>
        </div>

        <div class="share-actions-row">
          <a
            href="${escapeHtml(waShareUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn btn-whatsapp"
            id="share-whatsapp-main-btn"
          >
            Invia invito su WhatsApp
          </a>
          <button
            type="button"
            class="btn btn-secondary"
            id="copy-wa-message-btn"
            data-copy-text="${escapeHtml(waInviteText)}"
            data-copy-msg="Messaggio WhatsApp copiato!"
          >
            Copia testo messaggio
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            id="native-share-btn"
            data-native-share="1"
            data-share-title="${escapeHtml(event.title)}"
            data-share-text="${escapeHtml(waInviteText)}"
            data-share-url="${escapeHtml(inviteUrl)}"
          >
            Altri canali (SMS / Email)
          </button>
          <a href="/e/${encodeURIComponent(event.id)}" target="_blank" class="btn btn-secondary" id="preview-invite-btn">
            Vedi cartolina invito ↗
          </a>
        </div>
      </div>

      <!-- Secret Management Link reminder -->
      <div class="share-panel no-print" style="margin-top: 0.85rem; background: var(--accent-gold-soft);">
        <div class="field-label">2. Link riservato organizzatori (non inviare nel gruppo invitati)</div>
        <p class="field-hint" style="margin-top: 0.15rem;">
          Salva questa pagina nei preferiti o inviala solo agli altri catechisti/responsabili per consultare le adesioni:
        </p>
        <div class="copy-url-row" style="margin-bottom: 0;">
          <input
            type="text"
            id="secret-manage-url"
            readonly
            value="${escapeHtml(manageUrl)}"
            aria-label="Link riservato gestione"
          >
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            id="copy-manage-url-btn"
            data-copy-target="secret-manage-url"
            data-copy-msg="Link riservato copiato!"
          >
            Copia
          </button>
        </div>
      </div>
    </section>

    <!-- Real-time Attendance Stats & Guest List -->
    <section class="parchment-card">
      <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem;">
        <h2 style="margin: 0;">Riepilogo Adesioni</h2>
        <div class="share-actions-row no-print">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            id="copy-wa-summary-btn"
            data-copy-text="${escapeHtml(waSummaryText)}"
            data-copy-msg="Riepilogo adesioni copiato per WhatsApp!"
          >
            Copia elenco per WhatsApp
          </button>
          <a href="${escapeHtml(excelUrl)}" class="btn btn-secondary btn-sm" id="export-excel-btn">
            Scarica Excel (A4)
          </a>
        </div>
      </div>

      <div class="stats-strip">
        <div class="stat-tile stat-tile--highlight">
          <div class="stat-number" id="stat-confirmed-people">${stats.confirmedPeople}</div>
          <div class="stat-caption">Persone confermate</div>
        </div>
        <div class="stat-tile">
          <div class="stat-number" id="stat-yes-count">${stats.yesResponses}</div>
          <div class="stat-caption">Nuclei "Partecipo"</div>
        </div>
        <div class="stat-tile">
          <div class="stat-number" id="stat-maybe-people">${stats.maybePeople}</div>
          <div class="stat-caption">Persone "In forse"</div>
        </div>
        <div class="stat-tile">
          <div class="stat-number" id="stat-no-count">${stats.noResponses}</div>
          <div class="stat-caption">Non presenti</div>
        </div>
      </div>

      ${
        rsvps.length > 0
          ? `<div class="filter-bar no-print">
               <div class="filter-pills" role="tablist" aria-label="Filtra adesioni">
                 <button type="button" class="filter-pill is-active" data-rsvp-filter="all">
                   Tutti (${stats.totalResponses})
                 </button>
                 <button type="button" class="filter-pill" data-rsvp-filter="yes">
                   Partecipo (${stats.yesResponses})
                 </button>
                 <button type="button" class="filter-pill" data-rsvp-filter="maybe">
                   Forse (${stats.maybeResponses})
                 </button>
                 <button type="button" class="filter-pill" data-rsvp-filter="no">
                   Non posso (${stats.noResponses})
                 </button>
                 ${
                   stats.dietaryCount > 0
                     ? `<button type="button" class="filter-pill" data-rsvp-filter="notes">
                          Con note/esigenze (${stats.dietaryCount})
                        </button>`
                     : ''
                 }
               </div>
               <div style="min-width: 190px; flex: 0 1 220px;">
                 <input
                   type="text"
                   id="rsvp-search-input"
                   placeholder="Cerca nome..."
                   aria-label="Cerca nome tra le adesioni"
                   style="padding: 0.45rem 0.7rem; font-size: 0.88rem;"
                 >
               </div>
             </div>`
          : ''
      }

      <div class="rsvp-list" id="rsvp-guest-list">
        ${rsvpRowsHtml}
      </div>
    </section>

    <!-- Edit or Delete Event -->
    <section class="parchment-card no-print">
      <h2>Impostazioni Invito</h2>

      <details class="accordion-panel" id="edit-event-accordion">
        <summary>
          <span>Modifica dettagli dell’evento (data, luogo, programma)</span>
          <span aria-hidden="true">▾</span>
        </summary>
        <form
          method="POST"
          action="/g/${encodeURIComponent(event.manageToken)}/update"
          class="form-grid"
          id="update-event-form"
        >
          ${renderEventFormFields(event)}
          <div>
            <button type="submit" class="btn btn-primary" id="save-event-updates-btn">
              Salva modifiche
            </button>
          </div>
        </form>
      </details>

      <details class="accordion-panel" style="margin-top: 0.85rem;">
        <summary>
          <span style="color: var(--accent-crimson);">Elimina definitivamente questo invito</span>
          <span aria-hidden="true">▾</span>
        </summary>
        <p class="field-hint" style="margin-bottom: 0.9rem;">
          L’eliminazione cancellerà il link d’invito e tutte le adesioni raccolte per questo evento. L’operazione non è reversibile.
        </p>
        <form
          method="POST"
          action="/g/${encodeURIComponent(event.manageToken)}/delete"
          onsubmit="return confirm('Sei sicuro di voler eliminare definitivamente questo invito e tutte le sue adesioni?');"
        >
          <button type="submit" class="btn btn-danger-outline" id="delete-event-btn">
            Elimina invito e adesioni
          </button>
        </form>
      </details>

      <div style="margin-top: 1rem;">
        ${renderRetentionBanner()}
        ${
          event.expiresAt
            ? `<p class="field-hint" style="margin-top: 0.45rem;">
                 Data prevista pulizia automatica di questo invito: <strong>${escapeHtml(
                   formatItalianShortDate(event.expiresAt)
                 )}</strong>
               </p>`
            : ''
        }
      </div>
    </section>
  `;

  return renderLayout(
    {
      title: `Gestione: ${event.title}`,
      description: 'Pagina riservata organizzatori per la gestione delle adesioni.',
      canonicalUrl: manageUrl,
      navMode: 'organizer',
      session: opts.session || null,
      noIndex: true,
    },
    body
  );
}

export function renderNotFoundPage(baseUrl: string, message?: string): string {
  return renderLayout(
    {
      title: 'Invito non trovato — Inviti di Comunità',
      description: 'Il link richiesto non è disponibile o è stato rimosso.',
      noIndex: true,
    },
    `
      <section class="parchment-card" style="text-align: center;">
        <span class="eyebrow-tag">Pagina non trovata</span>
        <h1>Invito non disponibile</h1>
        <p class="lead-text">
          ${escapeHtml(
            message ||
              'Il link potrebbe essere incompleto oppure l’evento è stato chiuso dagli organizzatori.'
          )}
        </p>
        <a href="${escapeHtml(baseUrl || '/')}" class="btn btn-primary" id="back-home-btn">
          Crea un nuovo invito
        </a>
      </section>
    `
  );
}
