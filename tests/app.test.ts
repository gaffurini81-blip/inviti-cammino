import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { createApp } from '../src/app.js';
import { SQLiteEventStore } from '../src/store/sqlite.js';

function createTestContext() {
  const store = new SQLiteEventStore(':memory:');
  const app = createApp({
    store,
    sessionSecret: 'test-hmac-secret-key-2026',
    superAdminUser: 'mioadmin',
    superAdminPassword: 'supersecretpassword',
    cronCleanupToken: 'cron-token-xyz',
    publicBaseUrl: 'https://inviti.esempio.it',
  });
  return { store, app };
}

function extractCookiePair(res: Response, cookiePrefix: string): string {
  const raw = res.headers.get('set-cookie') || '';
  const parts = raw.split(/,(?=\s*[A-Za-z0-9_-]+=)/);
  for (const p of parts) {
    const pair = p.trim().split(';')[0];
    if (pair.startsWith(`${cookiePrefix}=`)) return pair;
  }
  return '';
}

test('Isolamento Multi-Comunità: Login, Registrazione libera, inviti visibili solo al proprietario e accesso libero invitati WhatsApp', async () => {
  const { app, store } = createTestContext();

  // 1. Utente non autenticato su / viene reindirizzato a /login
  const unauthHome = await app.request('/');
  assert.equal(unauthHome.status, 303);
  assert.equal(unauthHome.headers.get('location'), '/login');

  // Verifica presenza informativa 6 mesi sulla pagina di login
  const loginPageRes = await app.request('/login');
  assert.equal(loginPageRes.status, 200);
  const loginHtml = await loginPageRes.text();
  assert.match(loginHtml, /6 mesi/);
  assert.match(loginHtml, /Crea nuovo account/);

  // 2. Registrazione Responsabile 1ª Comunità (Marco)
  const reg1 = new FormData();
  reg1.set('displayName', 'Marco Rossi');
  reg1.set('communityName', '1ª Comunità San Giuseppe');
  reg1.set('email', 'marco@comunita1.it');
  reg1.set('password', 'password123');

  const regRes1 = await app.request('/register', { method: 'POST', body: reg1 });
  assert.equal(regRes1.status, 303);
  const cookieMarco = extractCookiePair(regRes1, 'cammino_session');
  assert.ok(cookieMarco, 'Deve impostare il cookie di sessione per Marco');

  // 3. Registrazione Responsabile 2ª Comunità (Luca)
  const reg2 = new FormData();
  reg2.set('displayName', 'Luca Bianchi');
  reg2.set('communityName', '2ª Comunità Santa Maria');
  reg2.set('email', 'luca@comunita2.it');
  reg2.set('password', 'password456');

  const regRes2 = await app.request('/register', { method: 'POST', body: reg2 });
  assert.equal(regRes2.status, 303);
  const cookieLuca = extractCookiePair(regRes2, 'cammino_session');
  assert.ok(cookieLuca);

  // 4. Marco crea un invito per la 1ª Comunità
  const evFormMarco = new FormData();
  evFormMarco.set('title', 'Convivenza Prima Comunità');
  evFormMarco.set('category', 'Convivenza');
  evFormMarco.set('community', '1ª Comunità San Giuseppe');
  evFormMarco.set('eventDate', '2027-01-17T09:00');
  evFormMarco.set('location', 'Casa San Paolo');

  const createMarcoRes = await app.request('/events', {
    method: 'POST',
    body: evFormMarco,
    headers: { Cookie: cookieMarco },
  });
  assert.equal(createMarcoRes.status, 303);
  const tokenMarco = (createMarcoRes.headers.get('location') || '')
    .replace('/g/', '')
    .split('?')[0];
  const eventMarco = await store.getEventByManageToken(tokenMarco);
  assert.ok(eventMarco);

  // 5. Luca crea un invito per la 2ª Comunità
  const evFormLuca = new FormData();
  evFormLuca.set('title', 'Agape Seconda Comunità');
  evFormLuca.set('category', 'Agape');
  evFormLuca.set('eventDate', '2027-02-14T20:30');
  evFormLuca.set('location', 'Saletta Parrocchiale');

  const createLucaRes = await app.request('/events', {
    method: 'POST',
    body: evFormLuca,
    headers: { Cookie: cookieLuca },
  });
  assert.equal(createLucaRes.status, 303);

  // 6. Verifica Bacheca semplificata (/), pagina /nuovo e isolamento su /inviti (attivi <= +2gg vs tutti)
  const dashMarcoHtml = await (
    await app.request('/', { headers: { Cookie: cookieMarco } })
  ).text();
  assert.match(dashMarcoHtml, /id="btn-manage-invites"/);
  assert.match(dashMarcoHtml, /id="btn-create-invite"/);
  assert.doesNotMatch(dashMarcoHtml, /id="create-event-form"/, 'Form creazione non deve più stare in home');
  assert.match(dashMarcoHtml, /retention-popup-backdrop/, 'Popup informativo 6 mesi presente');

  // Verifica pagina /nuovo senza campi data fine e scadenza adesioni
  const nuovoHtml = await (
    await app.request('/nuovo', { headers: { Cookie: cookieMarco } })
  ).text();
  assert.match(nuovoHtml, /id="create-event-form"/);
  assert.doesNotMatch(nuovoHtml, /name="eventEndDate"/);
  assert.doesNotMatch(nuovoHtml, /name="rsvpDeadline"/);

  // Creiamo per Marco un invito di 2 giorni fa (deve essere ATTIVO) e uno di 5 giorni fa (CONCLUSO)
  const formatLocalDay = (offsetDays: number) => {
    const d = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
    const ymd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Rome',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
    return `${ymd}T10:00`;
  };

  const evTwoDaysAgo = new FormData();
  evTwoDaysAgo.set('title', 'Incontro Di Due Giorni Fa');
  evTwoDaysAgo.set('category', 'Incontro di comunità');
  evTwoDaysAgo.set('eventDate', formatLocalDay(-2));
  evTwoDaysAgo.set('location', 'Saletta');
  await app.request('/events', {
    method: 'POST',
    body: evTwoDaysAgo,
    headers: { Cookie: cookieMarco },
  });

  const evFiveDaysAgo = new FormData();
  evFiveDaysAgo.set('title', 'Incontro Concluso Cinque Giorni Fa');
  evFiveDaysAgo.set('category', 'Incontro di comunità');
  evFiveDaysAgo.set('eventDate', formatLocalDay(-5));
  evFiveDaysAgo.set('location', 'Saletta');
  await app.request('/events', {
    method: 'POST',
    body: evFiveDaysAgo,
    headers: { Cookie: cookieMarco },
  });

  // Default /inviti mostra SOLO gli attivi di Marco (futuro + 2 giorni fa) e nasconde quello di 5 giorni fa e quello di Luca
  const activeMarcoHtml = await (
    await app.request('/inviti', { headers: { Cookie: cookieMarco } })
  ).text();
  assert.match(activeMarcoHtml, /Convivenza Prima Comunità/);
  assert.match(activeMarcoHtml, /Incontro Di Due Giorni Fa/);
  assert.doesNotMatch(activeMarcoHtml, /Incontro Concluso Cinque Giorni Fa/);
  assert.doesNotMatch(activeMarcoHtml, /Agape Seconda Comunità/);

  // /inviti?filtro=tutti mostra anche quello concluso di 5 giorni fa (ma mai quello di Luca)
  const allMarcoHtml = await (
    await app.request('/inviti?filtro=tutti', { headers: { Cookie: cookieMarco } })
  ).text();
  assert.match(allMarcoHtml, /Incontro Concluso Cinque Giorni Fa/);
  assert.doesNotMatch(allMarcoHtml, /Agape Seconda Comunità/);

  const activeLucaHtml = await (
    await app.request('/inviti', { headers: { Cookie: cookieLuca } })
  ).text();
  assert.match(activeLucaHtml, /Agape Seconda Comunità/);
  assert.doesNotMatch(activeLucaHtml, /Convivenza Prima Comunità/);

  // 7. Luca NON può accedere nemmeno conoscendo il link /g/:token di Marco (403 Forbidden)
  const crossAccess = await app.request(`/g/${tokenMarco}`, {
    headers: { Cookie: cookieLuca },
  });
  assert.equal(crossAccess.status, 403);

  // 8. Invitato da WhatsApp accede liberamente a /e/:slug SENZA alcun login!
  const guestInviteRes = await app.request(`/e/${eventMarco.id}`);
  assert.equal(guestInviteRes.status, 200);
  const guestHtml = await guestInviteRes.text();
  assert.match(guestHtml, /Convivenza Prima Comunità/);
  assert.doesNotMatch(guestHtml, /id="nav-create-link"/, 'Nessun pulsante organizzatore per gli invitati');

  const rsvpForm = new FormData();
  rsvpForm.set('guestName', 'Famiglia Verdi');
  rsvpForm.set('status', 'yes');
  rsvpForm.set('companionsCount', '2'); // 3 persone totali
  rsvpForm.set('dietaryNotes', '1 senza lattosio');

  const rsvpRes = await app.request(`/e/${eventMarco.id}/rsvp`, {
    method: 'POST',
    body: rsvpForm,
  });
  assert.equal(rsvpRes.status, 303);

  // Marco vede 3 persone confermate nella sua gestione
  const manageMarcoHtml = await (
    await app.request(`/g/${tokenMarco}`, { headers: { Cookie: cookieMarco } })
  ).text();
  assert.match(manageMarcoHtml, /id="stat-confirmed-people">3</);

  // Verifica export CSV con separatore ';' compatibile con Excel italiano
  const csvRes = await app.request(`/g/${tokenMarco}/export.csv`, {
    headers: { Cookie: cookieMarco },
  });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.match(csvText, /Nome \/ Famiglia;Stato;Accompagnatori;Totale Persone/);
  assert.match(csvText, /Famiglia Verdi;Partecipo;2;3;1 senza lattosio;/);

  // Verifica export Excel (.xlsx) A4 con 30 righe, formattazione condizionale e 3 counter in fondo
  const xlsxRes = await app.request(`/g/${tokenMarco}/export.xlsx`, {
    headers: { Cookie: cookieMarco },
  });
  assert.equal(xlsxRes.status, 200);
  assert.match(
    xlsxRes.headers.get('content-type') || '',
    /spreadsheetml\.sheet/
  );
  const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);

  const sheet = wb.getWorksheet('Adesioni');
  assert.ok(sheet, 'Deve esistere il foglio Adesioni');
  assert.equal(sheet.pageSetup.paperSize, 9, 'Deve essere formato A4');
  assert.equal(sheet.pageSetup.orientation, 'portrait');
  assert.equal(sheet.getCell('A1').value, 'CONVIVENZA PRIMA COMUNITÀ');
  assert.equal(sheet.getCell('B4').value, 'NOME / FAMIGLIA');
  assert.equal(sheet.getCell('C4').value, 'STATO');
  assert.equal(sheet.getCell('D4').value, 'TOTALE PERSONE');
  assert.equal(sheet.getCell('E4').value, 'NOTE / ESIGENZE ALIMENTARI');
  assert.equal(sheet.getCell('B5').value, 'Famiglia Verdi');
  assert.equal(sheet.getCell('D5').value, 3);
  // 30 righe predisposte (righe 5..34) + spacer riga 35 + 3 counter righe 36..38
  assert.equal(sheet.getCell('A34').value, 30);
  assert.equal(sheet.getCell('A36').value, 'PRESENTI (Partecipo)');
  assert.equal(sheet.getCell('A37').value, 'IN FORSE (Forse)');
  assert.equal(sheet.getCell('A38').value, 'ASSENTI (Non posso)');
  assert.deepEqual(sheet.getCell('D36').value, {
    formula: 'SUMIF(C5:C34,"Partecipo",D5:D34)',
    result: 3,
  });

  store.close();
});

test('Super Admin: statistiche per utente, consumo spazio e pulizia on-demand / periodica (> 6 mesi)', async () => {
  const { app, store } = createTestContext();

  // 1. Accesso negato a /superadmin senza login Super Admin
  const unauthSa = await app.request('/superadmin');
  assert.equal(unauthSa.status, 303);
  assert.equal(unauthSa.headers.get('location'), '/superadmin/login');

  // 2. Creiamo due utenti e iniettiamo un invito vecchio di 7 mesi (> 180 giorni) e uno recente
  const userA = await store.createLocalUser({
    email: 'catechista@parrocchia.it',
    displayName: 'Paolo Neri',
    communityName: '3ª Comunità',
    passwordHash: 'hash',
  });

  const recentEvent = await store.createEvent(
    {
      title: 'Convivenza Recente',
      category: 'Convivenza',
      community: '3ª Comunità',
      eventDate: '2027-03-10T09:00',
      eventEndDate: '',
      location: 'Roma',
      locationUrl: '',
      description: '',
      rsvpDeadline: '',
    },
    { ownerId: userA.id, ownerEmail: userA.email }
  );

  const oldEvent = await store.createEvent(
    {
      title: 'Vecchia Agape di 7 Mesi Fa',
      category: 'Agape',
      community: '3ª Comunità',
      eventDate: '2026-01-10T20:00',
      eventEndDate: '',
      location: 'Roma',
      locationUrl: '',
      description: '',
      rsvpDeadline: '',
    },
    { ownerId: userA.id, ownerEmail: userA.email }
  );

  await store.upsertRsvp({
    eventId: oldEvent.id,
    guestName: 'Ospite Storico',
    contact: '',
    status: 'yes',
    companionsCount: 1,
    dietaryNotes: '',
  });

  // Retrodatiamo `oldEvent` a 210 giorni fa (> 6 mesi) tramite SQL diretto sullo store di test
  const sevenMonthsAgoIso = new Date(Date.now() - 210 * 24 * 60 * 60 * 1000).toISOString();
  // @ts-expect-error accesso interno db per testare scadenza storica > 6 mesi
  store.db.prepare('UPDATE events SET created_at = ? WHERE id = ?').run(sevenMonthsAgoIso, oldEvent.id);

  // 3. Login Super Admin
  const saForm = new FormData();
  saForm.set('username', 'mioadmin');
  saForm.set('password', 'supersecretpassword');
  const saLoginRes = await app.request('/superadmin/login', { method: 'POST', body: saForm });
  assert.equal(saLoginRes.status, 303);
  const saCookie = extractCookiePair(saLoginRes, 'cammino_superadmin');
  assert.ok(saCookie);

  // 4. Verifica Console Super Admin prima della pulizia
  const saDashBefore = await (
    await app.request('/superadmin', { headers: { Cookie: saCookie } })
  ).text();
  assert.match(saDashBefore, /id="sa-total-users">1</);
  assert.match(saDashBefore, /id="sa-total-events">2</);
  assert.match(saDashBefore, /id="sa-expired-events">1</);
  assert.match(saDashBefore, /Paolo Neri/);
  assert.match(saDashBefore, /1,00 GB/);

  // 5. Esecuzione pulizia On-Demand dal bottone Super Admin
  const cleanupRes = await app.request('/superadmin/cleanup', {
    method: 'POST',
    headers: { Cookie: saCookie },
  });
  assert.equal(cleanupRes.status, 303);
  assert.equal(cleanupRes.headers.get('location'), '/superadmin?pulizia=1&ev=1&rs=1');

  // 6. Verifica che l'evento > 6 mesi e le sue adesioni siano stati eliminati, mentre quello recente è intatto
  assert.equal(await store.getEventBySlug(oldEvent.id), null);
  assert.ok(await store.getEventBySlug(recentEvent.id));

  const saDashAfter = await (
    await app.request('/superadmin?pulizia=1&ev=1&rs=1', { headers: { Cookie: saCookie } })
  ).text();
  assert.match(saDashAfter, /id="sa-total-events">1</);
  assert.match(saDashAfter, /id="sa-expired-events">0</);
  assert.match(saDashAfter, /Pulizia completata!/);

  // 7. Verifica anche l'endpoint cron periodico protetto da bearer token
  const cronUnauthorized = await app.request('/api/cron/cleanup', { method: 'POST' });
  assert.equal(cronUnauthorized.status, 401);

  const cronAuthorized = await app.request('/api/cron/cleanup', {
    method: 'POST',
    headers: { Authorization: 'Bearer cron-token-xyz' },
  });
  assert.equal(cronAuthorized.status, 200);

  store.close();
});
