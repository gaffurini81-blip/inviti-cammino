#!/usr/bin/env bash
set -euo pipefail

# Script di deploy a costo €0 (Always Free) su Google Cloud Run + Cloud Firestore
# con autenticazione multi-comunità, Super Admin riservato e pulizia automatica TTL a 6 mesi.
#
# Uso:
#   PROJECT_ID="il-tuo-progetto-gcp" \
#   SUPER_ADMIN_USER="tuo-utente-admin" \
#   SUPER_ADMIN_PASSWORD="tua-password-segreta" \
#   ./deploy.sh
#
# Opzionale per abilitare anche il bottone "Accedi con Google":
#   GOOGLE_CLIENT_ID="xxx.apps.googleusercontent.com" ... ./deploy.sh

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
REGION="${REGION:-us-central1}"
SERVICE_NAME="${SERVICE_NAME:-inviti-cammino}"

if [[ -z "$PROJECT_ID" ]]; then
  echo "Errore: imposta PROJECT_ID (es. PROJECT_ID=mio-progetto SUPER_ADMIN_PASSWORD=... ./deploy.sh)"
  exit 1
fi

if [[ -z "${SUPER_ADMIN_PASSWORD:-}" ]]; then
  echo "Errore: imposta SUPER_ADMIN_PASSWORD per proteggere la tua console /superadmin."
  exit 1
fi

SUPER_ADMIN_USER="${SUPER_ADMIN_USER:-superadmin}"
SESSION_SECRET="${SESSION_SECRET:-$(openssl rand -hex 32)}"

echo "==> Progetto Google Cloud: $PROJECT_ID (Regione: $REGION, Servizio: $SERVICE_NAME)"

echo "==> Abilitazione API Cloud Run, Cloud Build, Artifact Registry e Firestore..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  firestore.googleapis.com \
  --project "$PROJECT_ID"

# Crea il database Firestore (Native mode) se non esiste ancora
if ! gcloud firestore databases describe --database="(default)" --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "==> Creazione database Cloud Firestore (Native mode)..."
  gcloud firestore databases create \
    --database="(default)" \
    --location="$REGION" \
    --type=firestore-native \
    --project="$PROJECT_ID"
fi

# Abilita la policy TTL nativa a costo €0 su Cloud Firestore sul campo `ttlExpireAt` (6 mesi)
echo "==> Configurazione pulizia automatica nativa Firestore TTL (6 mesi) su events e rsvps..."
gcloud firestore fields ttls update ttlExpireAt \
  --collection-group=events \
  --enable-ttl \
  --project="$PROJECT_ID" >/dev/null 2>&1 || true

gcloud firestore fields ttls update ttlExpireAt \
  --collection-group=rsvps \
  --enable-ttl \
  --project="$PROJECT_ID" >/dev/null 2>&1 || true

ENV_VARS="STORAGE_BACKEND=firestore,SUPER_ADMIN_USER=${SUPER_ADMIN_USER},SUPER_ADMIN_PASSWORD=${SUPER_ADMIN_PASSWORD},SESSION_SECRET=${SESSION_SECRET}"
if [[ -n "${GOOGLE_CLIENT_ID:-}" ]]; then
  ENV_VARS="${ENV_VARS},GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID}"
fi

echo "==> Deploy su Google Cloud Run (scale-to-zero automatico)..."
gcloud run deploy "$SERVICE_NAME" \
  --source . \
  --project "$PROJECT_ID" \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 3 \
  --memory 256Mi \
  --cpu 1 \
  --set-env-vars "$ENV_VARS"

SERVICE_URL="$(gcloud run services describe "$SERVICE_NAME" --project "$PROJECT_ID" --region "$REGION" --format='value(status.url)')"
echo ""
echo "Deploy completato!"
echo "  App Responsabili:  $SERVICE_URL/login"
echo "  Console SuperAdmin: $SERVICE_URL/superadmin"
