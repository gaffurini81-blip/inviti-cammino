import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SessionPayload } from '../auth.js';
import { escapeHtml } from '../utils.js';

const __layoutDir = path.dirname(fileURLToPath(import.meta.url));
const __publicDir = path.resolve(__layoutDir, '../../public');

function computeAssetVersion(): string {
  try {
    const css = fs.readFileSync(path.join(__publicDir, 'styles.css'));
    const js = fs.readFileSync(path.join(__publicDir, 'app.js'));
    return crypto.createHash('sha1').update(css).update(js).digest('hex').slice(0, 8);
  } catch {
    return String(Date.now());
  }
}

const ASSET_VERSION = computeAssetVersion();

export type NavContextMode = 'guest' | 'auth' | 'organizer' | 'superadmin';

export interface PageMeta {
  title: string;
  description: string;
  canonicalUrl?: string;
  ogImageUrl?: string;
  noIndex?: boolean;
  navMode?: NavContextMode;
  session?: SessionPayload | null;
  extraHeadHtml?: string;
}

export const CROSS_ORNAMENT_SVG = `<svg class="ornament-cross" width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
  <path d="M14 2v24M5 10.5h18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  <circle cx="14" cy="10.5" r="2.3" fill="var(--bg-card)" stroke="currentColor" stroke-width="1.3"/>
  <path d="M14 2V4.5M14 23.5V26M5 10.5H7.5M20.5 10.5H23" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>
</svg>`;

export function renderRetentionBanner(): string {
  return `
    <div class="retention-banner" role="note" id="retention-policy-note">
      <div class="retention-banner__icon" aria-hidden="true">⏳</div>
      <div class="retention-banner__body">
        <strong>Conservazione dati (6 mesi):</strong> per tutelare la riservatezza delle comunità e mantenere il servizio gratuito, gli inviti e le relative adesioni più vecchi di <strong>6 mesi</strong> vengono eliminati automaticamente. Puoi esportare in ogni momento l’elenco in Excel/CSV.
      </div>
    </div>
  `;
}

export function renderLayout(meta: PageMeta, bodyHtml: string): string {
  const ogImage = meta.ogImageUrl || '/og-banner.jpg';
  const robotsTag = meta.noIndex
    ? '<meta name="robots" content="noindex, nofollow">'
    : '<meta name="robots" content="index, follow">';

  const navMode = meta.navMode || 'organizer';
  const session = meta.session || null;

  let headerRightHtml = '';
  if (navMode === 'guest') {
    // Cartolina invitato da WhatsApp: pulitissima, nessuna distrazione organizzatore
    headerRightHtml = `<span class="guest-header-badge">Invito Comunitario</span>`;
  } else if (navMode === 'auth') {
    headerRightHtml = '';
  } else if (navMode === 'superadmin') {
    headerRightHtml = `
      <nav class="header-nav" aria-label="Menu Super Admin">
        <a href="/" class="header-action-link" id="nav-dashboard-link">Bacheca</a>
        <form method="POST" action="/superadmin/logout" style="margin:0;">
          <button type="submit" class="header-logout-btn" id="nav-superadmin-logout">Esci Admin</button>
        </form>
      </nav>
    `;
  } else if (session) {
    headerRightHtml = `
      <nav class="header-nav" aria-label="Menu Responsabile">
        ${
          session.isSuperAdmin
            ? `<a href="/superadmin" class="header-action-link header-action-link--gold" id="nav-superadmin-link">Super Admin</a>`
            : ''
        }
        <a href="/nuovo" class="header-action-link" id="nav-create-link">+ Nuovo</a>
        <form method="POST" action="/logout" style="margin:0;">
          <button type="submit" class="header-logout-btn" id="nav-logout-btn" title="Esci (${escapeHtml(
            session.email
          )})">Esci</button>
        </form>
      </nav>
    `;
  } else {
    headerRightHtml = `<a href="/login" class="header-action-link" id="nav-login-link">Accedi</a>`;
  }

  // Modal informativo di prima accoglienza sui 6 mesi per i responsabili autenticati
  const showRetentionPopup = navMode === 'organizer' && Boolean(session);

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>${escapeHtml(meta.title)}</title>
  <meta name="description" content="${escapeHtml(meta.description)}">
  ${robotsTag}
  <meta name="theme-color" content="#7B2D26">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="default">
  <meta name="apple-mobile-web-app-title" content="Inviti Comunità">
  <link rel="manifest" href="/manifest.webmanifest">

  <!-- Open Graph / WhatsApp Rich Link Preview -->
  <meta property="og:type" content="website">
  <meta property="og:locale" content="it_IT">
  <meta property="og:site_name" content="Inviti di Comunità">
  <meta property="og:title" content="${escapeHtml(meta.title)}">
  <meta property="og:description" content="${escapeHtml(meta.description)}">
  ${meta.canonicalUrl ? `<meta property="og:url" content="${escapeHtml(meta.canonicalUrl)}">` : ''}
  <meta property="og:image" content="${escapeHtml(ogImage)}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">

  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23FAF6EF'/%3E%3Cpath d='M16 5v22M8 13h16' stroke='%237B2D26' stroke-width='2.5' stroke-linecap='round'/%3E%3Ccircle cx='16' cy='13' r='2.5' fill='%23B58932'/%3E%3C/svg%3E">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles.css?v=${ASSET_VERSION}">
  ${meta.extraHeadHtml || ''}
</head>
<body>
  <div class="page-shell">
    <header class="site-header">
      <a href="${navMode === 'guest' ? '#' : '/'}" class="brand-link" id="nav-home-link"${
    navMode === 'guest' ? ' onclick="return false;" style="cursor:default;"' : ''
  }>
        ${CROSS_ORNAMENT_SVG}
        <span class="brand-title">Inviti di Comunità</span>
      </a>
      ${headerRightHtml}
    </header>

    <main class="main-container">
      ${bodyHtml}
    </main>

    <footer class="site-footer">
      <div class="ornament-divider" aria-hidden="true">
        <span></span>
        <i>✦</i>
        <span></span>
      </div>
      <p>Servizio gratuito per inviti e adesioni comunitarie · Nessuna app da installare</p>
      <p class="footer-sub-links">
        ${
          navMode === 'guest'
            ? `<a href="/login">Area Responsabili</a>`
            : `<a href="/">Bacheca Responsabili</a> · <a href="/superadmin">Super Admin</a>`
        }
      </p>
    </footer>
  </div>

  ${
    showRetentionPopup
      ? `<div id="retention-popup-backdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="retention-modal-title" hidden>
           <div class="modal-card">
             <span class="eyebrow-tag">Informativa Conservazione Dati</span>
             <h2 id="retention-modal-title" style="margin-top:0.2rem;">Pulizia automatica dopo 6 mesi</h2>
             <p class="lead-text" style="font-size:0.95rem; margin-bottom:1rem;">
               Per mantenere la piattaforma leggera, gratuita e rispettosa della privacy delle comunità,
               <strong>tutti gli inviti e le adesioni più vecchi di 6 mesi vengono eliminati automaticamente</strong>.
             </p>
             <p class="field-hint" style="margin-bottom:1.25rem;">
               Prima della scadenza puoi sempre scaricare l’elenco partecipanti in formato Excel / CSV dalla pagina di gestione dell’invito.
             </p>
             <button type="button" class="btn btn-primary btn-full" id="accept-retention-popup-btn">
               Ho capito, prosegui
             </button>
           </div>
         </div>`
      : ''
  }

  <div id="toast-banner" class="toast-banner" role="status" aria-live="polite" hidden></div>
  <script src="/app.js?v=${ASSET_VERSION}" defer></script>
</body>
</html>`;
}
