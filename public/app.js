(() => {
  function showToast(message) {
    const toast = document.getElementById('toast-banner');
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 2600);
  }

  async function copyToClipboard(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg || 'Copiato negli appunti');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(successMsg || 'Copiato negli appunti');
    }
  }

  // Event delegation for mobile-friendly interactive actions
  document.addEventListener('click', (e) => {
    // 1. Switch Login / Registration tabs without page reload
    const authSwitch = e.target.closest('[data-auth-switch]');
    if (authSwitch) {
      const mode = authSwitch.getAttribute('data-auth-switch');
      const loginForm = document.getElementById('auth-form-login');
      const regForm = document.getElementById('auth-form-register');
      const tabLogin = document.getElementById('tab-btn-login');
      const tabReg = document.getElementById('tab-btn-register');
      const heading = document.getElementById('auth-page-heading');
      if (loginForm && regForm && tabLogin && tabReg) {
        const isReg = mode === 'register';
        loginForm.hidden = isReg;
        regForm.hidden = !isReg;
        tabLogin.classList.toggle('is-active', !isReg);
        tabReg.classList.toggle('is-active', isReg);
        if (heading) {
          heading.textContent = isReg
            ? 'Registra la tua Comunità'
            : 'Accedi ai tuoi inviti';
        }
      }
      return;
    }

    // 2. Show / Hide Password toggle on smartphone keyboards
    const pwdToggle = e.target.closest('[data-toggle-password]');
    if (pwdToggle) {
      const inputId = pwdToggle.getAttribute('data-toggle-password');
      const input = document.getElementById(inputId);
      if (input) {
        const isPwd = input.type === 'password';
        input.type = isPwd ? 'text' : 'password';
        pwdToggle.textContent = isPwd ? 'Nascondi' : 'Mostra';
      }
      return;
    }

    // 3. Copy input target
    const copyBtn = e.target.closest('[data-copy-target]');
    if (copyBtn) {
      const targetId = copyBtn.getAttribute('data-copy-target');
      const msg = copyBtn.getAttribute('data-copy-msg') || 'Link copiato!';
      const el = document.getElementById(targetId);
      if (el) {
        const val = 'value' in el ? el.value : el.textContent;
        copyToClipboard(val, msg);
      }
      return;
    }

    // 4. Copy arbitrary text attribute
    const copyTextBtn = e.target.closest('[data-copy-text]');
    if (copyTextBtn) {
      const text = copyTextBtn.getAttribute('data-copy-text');
      const msg = copyTextBtn.getAttribute('data-copy-msg') || 'Testo copiato!';
      if (text) copyToClipboard(text, msg);
      return;
    }

    // 5. Native share sheet on iOS / Android
    const shareBtn = e.target.closest('[data-native-share]');
    if (shareBtn) {
      const title = shareBtn.getAttribute('data-share-title') || document.title;
      const text = shareBtn.getAttribute('data-share-text') || '';
      const url = shareBtn.getAttribute('data-share-url') || window.location.href;
      if (navigator.share) {
        navigator.share({ title, text, url }).catch(() => {});
      } else {
        copyToClipboard(url, 'Link invito copiato!');
      }
      return;
    }

    // 6. Quick dietary chips
    const chip = e.target.closest('[data-Append-Note]');
    if (chip) {
      const noteValue = chip.getAttribute('data-Append-Note');
      const textarea = document.getElementById('rsvp-dietary-notes');
      if (textarea && noteValue) {
        const current = textarea.value.trim();
        if (!current.toLowerCase().includes(noteValue.toLowerCase())) {
          textarea.value = current ? `${current}, ${noteValue}` : noteValue;
        }
        textarea.focus();
      }
      return;
    }
  });

  // 6-Month Retention Informative Popup (shown once per device to authenticated organizers)
  const retentionModal = document.getElementById('retention-popup-backdrop');
  const acceptRetentionBtn = document.getElementById('accept-retention-popup-btn');
  if (retentionModal && acceptRetentionBtn) {
    try {
      const alreadyAck = localStorage.getItem('cammino_retention_6m_ack');
      if (!alreadyAck) {
        retentionModal.hidden = false;
      }
      acceptRetentionBtn.addEventListener('click', () => {
        try {
          localStorage.setItem('cammino_retention_6m_ack', '1');
        } catch {
          // ignore storage limits
        }
        retentionModal.hidden = true;
      });
    } catch {
      // ignore if localStorage blocked
    }
  }

  // Prevent accidental double-tap form submissions on mobile connections
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn && !submitBtn.disabled) {
      setTimeout(() => {
        submitBtn.disabled = true;
      }, 10);
    }
  });

  // Companions stepper & dynamic party total on RSVP page
  const rsvpForm = document.getElementById('rsvp-form');
  if (rsvpForm) {
    const companionsInput = document.getElementById('rsvp-companions');
    const companionsWrapper = document.getElementById('companions-section');
    const totalBadge = document.getElementById('party-total-badge');
    const decBtn = document.getElementById('stepper-dec');
    const incBtn = document.getElementById('stepper-inc');
    const statusRadios = rsvpForm.querySelectorAll('input[name="status"]');

    function getSelectedStatus() {
      for (const r of statusRadios) {
        if (r.checked) return r.value;
      }
      return 'yes';
    }

    function refreshCompanionsUI() {
      if (!companionsInput) return;
      const status = getSelectedStatus();
      const count = Math.max(0, Math.min(25, parseInt(companionsInput.value || '0', 10) || 0));
      companionsInput.value = String(count);

      if (companionsWrapper) {
        companionsWrapper.style.display = status === 'no' ? 'none' : '';
      }

      if (totalBadge) {
        const total = 1 + count;
        totalBadge.textContent =
          count === 0
            ? 'Totale: 1 persona (solo tu)'
            : `Totale: ${total} persone (tu + ${count})`;
      }
    }

    if (decBtn && companionsInput) {
      decBtn.addEventListener('click', () => {
        const cur = parseInt(companionsInput.value || '0', 10) || 0;
        companionsInput.value = String(Math.max(0, cur - 1));
        refreshCompanionsUI();
      });
    }

    if (incBtn && companionsInput) {
      incBtn.addEventListener('click', () => {
        const cur = parseInt(companionsInput.value || '0', 10) || 0;
        companionsInput.value = String(Math.min(25, cur + 1));
        refreshCompanionsUI();
      });
    }

    if (companionsInput) {
      companionsInput.addEventListener('input', refreshCompanionsUI);
    }

    for (const radio of statusRadios) {
      radio.addEventListener('change', refreshCompanionsUI);
    }

    refreshCompanionsUI();
  }

  // Client-side filter on Manage page RSVP list
  const filterButtons = document.querySelectorAll('[data-rsvp-filter]');
  if (filterButtons.length > 0) {
    const rows = document.querySelectorAll('[data-rsvp-status]');
    const searchInput = document.getElementById('rsvp-search-input');
    let activeFilter = 'all';

    function applyFilter() {
      const q = (searchInput ? searchInput.value : '').trim().toLowerCase();
      for (const row of rows) {
        const st = row.getAttribute('data-rsvp-status');
        const name = (row.getAttribute('data-rsvp-name') || '').toLowerCase();
        const hasNote = row.getAttribute('data-rsvp-has-note') === '1';

        const statusMatch =
          activeFilter === 'all' ||
          (activeFilter === 'notes' ? hasNote : st === activeFilter);
        const nameMatch = !q || name.includes(q);

        row.style.display = statusMatch && nameMatch ? '' : 'none';
      }
    }

    for (const btn of filterButtons) {
      btn.addEventListener('click', () => {
        for (const b of filterButtons) b.classList.remove('is-active');
        btn.classList.add('is-active');
        activeFilter = btn.getAttribute('data-rsvp-filter') || 'all';
        applyFilter();
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', applyFilter);
    }
  }
})();
