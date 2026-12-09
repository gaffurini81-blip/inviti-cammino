# Inviti di Comunità (Tema Cammino Neocatecumenale)

Piattaforma web **multi-comunità e multi-evento** ottimizzata per **smartphone**, progettata per creare inviti digitali, condividerli su **WhatsApp** con anteprima grafica (Open Graph) e raccogliere le adesioni (**RSVP**: *Partecipo / Forse / Non posso*, accompagnatori, note ed esigenze alimentari) **senza che gli invitati debbano installare alcuna app o fare login**.

Pensata per girare su **Google Cloud Run + Cloud Firestore** nel piano **Always Free (€0/mese e manutenzione zero)**.

---

## Architettura Multi-Comunità, Privacy & Super Admin

1. **Accesso Responsabili (`/login`) e Isolamento Totale**:
   - Ogni responsabile di comunità può registrarsi liberamente (Email + Password oppure **Accedi con Google**, se configurato `GOOGLE_CLIENT_ID`).
   - Una volta effettuato il login, ciascun responsabile vede e gestisce **esclusivamente gli inviti creati dal proprio account** (`ownerId`). Nessuna comunità può accedere agli inviti o alle adesioni delle altre.
2. **Accesso Libero per gli Invitati (`/e/<slug>`)**:
   - Chi riceve il link su WhatsApp apre direttamente la cartolina d'invito nel browser dello smartphone (senza login e senza barra di navigazione organizzatore) e risponde in pochi secondi.
3. **Pulizia Automatica ogni 6 Mesi + Informativa Utente**:
   - Un popup informativo al primo accesso e una nota fissa informano i responsabili che **gli inviti e le adesioni più vecchi di 6 mesi (180 giorni) vengono eliminati automaticamente** (con possibilità di scaricare prima il file Excel/CSV).
   - La pulizia avviene automaticamente sia tramite **TTL nativo di Cloud Firestore** (`ttlExpireAt`), sia tramite job periodico integrato nel server.
4. **Console Riservata Super Admin (`/superadmin`)**:
   - Protetta dalle tue credenziali esclusive (`SUPER_ADMIN_USER` e `SUPER_ADMIN_PASSWORD`).
   - Mostra il **numero di inviti e adesioni divisi per utente**, la **barra di consumo spazio** rispetto al limite gratuito di `1,00 GB` di Firestore e il pulsante per **avviare on-demand la pulizia delle richieste più vecchie di 6 mesi**.

---

## Avvio in locale (Sviluppo e Test)

```bash
npm install
npm run dev
```

- **Login / Registrazione Responsabili**: `http://localhost:8080/login`
- **Console Super Admin** (default locale: `superadmin` / `superadmin`): `http://localhost:8080/superadmin`

Per eseguire i test end-to-end e compilare TypeScript:

```bash
npm test
npm run build
```

---

## Deploy su Google Cloud (Costo €0 — Always Free)

```bash
chmod +x deploy.sh
PROJECT_ID="il-tuo-progetto-gcp" \
SUPER_ADMIN_USER="tuo-admin" \
SUPER_ADMIN_PASSWORD="una-password-molto-robusta" \
./deploy.sh
```

*(Opzionale)* Per attivare anche il pulsante **"Continua con Google"** nella pagina di login, crea un *OAuth 2.0 Web Client ID* nella console Google Cloud del progetto e aggiungilo al comando:

```bash
GOOGLE_CLIENT_ID="123456-abc.apps.googleusercontent.com" \
PROJECT_ID="il-tuo-progetto-gcp" \
SUPER_ADMIN_USER="tuo-admin" \
SUPER_ADMIN_PASSWORD="una-password-molto-robusta" \
./deploy.sh
```
