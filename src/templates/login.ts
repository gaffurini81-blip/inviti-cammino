import { escapeHtml } from '../utils.js';
import { CROSS_ORNAMENT_SVG, renderLayout, renderRetentionBanner } from './layout.js';

export interface LoginPageOptions {
  baseUrl: string;
  mode?: 'login' | 'register';
  nextUrl?: string;
  error?: string;
  googleClientId?: string;
  prefill?: {
    email?: string;
    displayName?: string;
    communityName?: string;
  };
}

export function renderLoginPage(opts: LoginPageOptions): string {
  const mode = opts.mode || 'login';
  const nextVal = opts.nextUrl || '/';
  const pre = opts.prefill || {};
  const googleClientId = opts.googleClientId || '';

  const googleSignInHtml = googleClientId
    ? `
      <div class="google-signin-wrapper">
        <div id="g_id_onload"
             data-client_id="${escapeHtml(googleClientId)}"
             data-context="signin"
             data-ux_mode="popup"
             data-login_uri="${escapeHtml(opts.baseUrl)}/auth/google?next=${encodeURIComponent(
        nextVal
      )}"
             data-auto_prompt="false">
        </div>
        <div class="g_id_signin"
             data-type="standard"
             data-shape="rectangular"
             data-theme="outline"
             data-text="continue_with"
             data-size="large"
             data-logo_alignment="left"
             data-width="340">
        </div>
      </div>
      <div class="auth-or-divider"><span>oppure con email</span></div>
    `
    : '';

  const body = `
    <section class="parchment-card parchment-card--framed auth-card">
      <div class="invite-header">
        <div class="invite-banner-art" aria-hidden="true">
          ${CROSS_ORNAMENT_SVG}
        </div>
        <span class="eyebrow-tag">Area Responsabili di Comunità</span>
        <h1 id="auth-page-heading">${mode === 'register' ? 'Registra la tua Comunità' : 'Accedi ai tuoi inviti'}</h1>
        <p class="lead-text" style="margin-bottom: 1.1rem;">
          Ogni responsabile vede e gestisce esclusivamente gli inviti creati con il proprio accesso.
          <em>Gli invitati che ricevono il link su WhatsApp non devono registrarsi.</em>
        </p>
      </div>

      <!-- Selettore Accedi / Nuovo Account ottimizzato touch per smartphone -->
      <div class="auth-tabs" role="tablist" aria-label="Modalità di accesso">
        <button
          type="button"
          class="auth-tab-btn${mode === 'login' ? ' is-active' : ''}"
          id="tab-btn-login"
          data-auth-switch="login"
        >
          Accedi
        </button>
        <button
          type="button"
          class="auth-tab-btn${mode === 'register' ? ' is-active' : ''}"
          id="tab-btn-register"
          data-auth-switch="register"
        >
          Nuovo Account
        </button>
      </div>

      ${
        opts.error
          ? `<div class="notice-box notice-box--error" id="auth-error-alert" role="alert">
               ${escapeHtml(opts.error)}
             </div>`
          : ''
      }

      ${googleSignInHtml}

      <!-- FORM LOGIN -->
      <form
        method="POST"
        action="/login"
        class="form-grid"
        id="auth-form-login"
        ${mode === 'register' ? 'hidden' : ''}
      >
        <input type="hidden" name="next" value="${escapeHtml(nextVal)}">

        <div class="field-group">
          <label class="field-label" for="login-email">Email *</label>
          <input
            type="email"
            id="login-email"
            name="email"
            required
            autocomplete="username"
            autocapitalize="none"
            inputmode="email"
            placeholder="nome@esempio.it"
            value="${escapeHtml(pre.email || '')}"
          >
        </div>

        <div class="field-group">
          <label class="field-label" for="login-password">Password *</label>
          <div class="password-input-wrap">
            <input
              type="password"
              id="login-password"
              name="password"
              required
              autocomplete="current-password"
              placeholder="Inserisci la tua password"
            >
            <button
              type="button"
              class="password-toggle-btn"
              data-toggle-password="login-password"
              aria-label="Mostra o nascondi password"
            >
              Mostra
            </button>
          </div>
        </div>

        <label class="checkbox-row">
          <input type="checkbox" name="remember" value="1" checked>
          <span>Resta collegato su questo smartphone (30 giorni)</span>
        </label>

        <button type="submit" class="btn btn-primary btn-full" id="submit-login-btn">
          Entra nella Bacheca
        </button>

        <button
          type="button"
          class="btn btn-secondary btn-full"
          id="open-register-form-btn"
          data-auth-switch="register"
        >
          Crea nuovo account
        </button>
      </form>

      <!-- FORM REGISTRAZIONE LIBERA MULTI-COMUNITÀ -->
      <form
        method="POST"
        action="/register"
        class="form-grid"
        id="auth-form-register"
        ${mode === 'login' ? 'hidden' : ''}
      >
        <input type="hidden" name="next" value="${escapeHtml(nextVal)}">

        <div class="field-group">
          <label class="field-label" for="reg-name">Il tuo Nome (Responsabile / Catechista) *</label>
          <input
            type="text"
            id="reg-name"
            name="displayName"
            required
            maxlength="100"
            autocomplete="name"
            placeholder="es. Marco Rossi"
            value="${escapeHtml(pre.displayName || '')}"
          >
        </div>

        <div class="field-group">
          <label class="field-label" for="reg-community">
            Comunità / Parrocchia <span class="field-optional">(opzionale)</span>
          </label>
          <input
            type="text"
            id="reg-community"
            name="communityName"
            maxlength="140"
            placeholder="es. 2ª Comunità · Parrocchia San Giuseppe"
            value="${escapeHtml(pre.communityName || '')}"
          >
        </div>

        <div class="field-group">
          <label class="field-label" for="reg-email">Email *</label>
          <input
            type="email"
            id="reg-email"
            name="email"
            required
            autocomplete="email"
            autocapitalize="none"
            inputmode="email"
            placeholder="nome@esempio.it"
            value="${escapeHtml(pre.email || '')}"
          >
        </div>

        <div class="field-group">
          <label class="field-label" for="reg-password">Scegli una Password * <span class="field-optional">(min. 6 caratteri)</span></label>
          <div class="password-input-wrap">
            <input
              type="password"
              id="reg-password"
              name="password"
              required
              minlength="6"
              autocomplete="new-password"
              placeholder="Almeno 6 caratteri"
            >
            <button
              type="button"
              class="password-toggle-btn"
              data-toggle-password="reg-password"
              aria-label="Mostra o nascondi password"
            >
              Mostra
            </button>
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-full" id="submit-register-btn">
          Crea account e inizia
        </button>

        <button
          type="button"
          class="btn btn-secondary btn-full"
          id="back-to-login-btn"
          data-auth-switch="login"
        >
          ← Hai già un account? Torna al Login
        </button>
      </form>

      <div style="margin-top: 1.25rem;">
        ${renderRetentionBanner()}
      </div>
    </section>
  `;

  return renderLayout(
    {
      title: 'Accesso Responsabili — Inviti di Comunità',
      description:
        'Accedi o registra la tua comunità per creare inviti su WhatsApp e raccogliere le adesioni in uno spazio riservato.',
      canonicalUrl: `${opts.baseUrl}/login`,
      navMode: 'auth',
      noIndex: true,
      extraHeadHtml: googleClientId
        ? '<script src="https://accounts.google.com/gsi/client" async defer></script>'
        : '',
    },
    body
  );
}
