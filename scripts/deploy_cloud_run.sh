#!/usr/bin/env bash
# Deploy RippleOps to Cloud Run (API + web) using Cloud Build from source.
#
#   PROJECT=my-project REGION=us-central1 APP_PASSWORD=... JUDGE_PASSWORD=... scripts/deploy_cloud_run.sh
#
# APP_PASSWORD / JUDGE_PASSWORD (optional) put the web app behind a sign-in page; each
# password opens its own workspace ("team" / "judge"). Demo state is kept in Firestore,
# and a generated API_SHARED_KEY lets only the web service call the API. The passwords and
# the key are stored in Secret Manager: pass them once, and later deploys reuse the stored
# values. DEMO_GUARDRAIL_TEST=true (optional) turns on the guardrail demo.
#
# Prerequisites: gcloud authenticated with rights to enable services, create a
# service account and deploy Cloud Run; BigQuery seeded with
# scripts/seed_bigquery.py --project "$PROJECT".
set -euo pipefail

PROJECT="${PROJECT:?Set PROJECT to your Google Cloud project ID}"
REGION="${REGION:-us-central1}"
DATASET="${DATASET:-rippleops}"
GEMINI_MODEL="${GEMINI_MODEL:-gemini-3.8-flash}"
GEMINI_LOCATION="${GEMINI_LOCATION:-global}"
SA_NAME="rippleops-api"
SA="${SA_NAME}@${PROJECT}.iam.gserviceaccount.com"
WEB_SA="rippleops-web@${PROJECT}.iam.gserviceaccount.com"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "==> Enabling services"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  bigquery.googleapis.com aiplatform.googleapis.com firestore.googleapis.com secretmanager.googleapis.com \
  --project "$PROJECT"

echo "==> Firestore database for demo state"
gcloud firestore databases describe --database "(default)" --project "$PROJECT" >/dev/null 2>&1 || \
  gcloud firestore databases create --database "(default)" --location "$REGION" --type firestore-native \
    --project "$PROJECT" --quiet

echo "==> Least-privilege service accounts"
gcloud iam service-accounts describe "$SA" --project "$PROJECT" >/dev/null 2>&1 || \
  gcloud iam service-accounts create "$SA_NAME" --project "$PROJECT" --display-name "RippleOps API"
for role in roles/bigquery.jobUser roles/bigquery.dataViewer roles/aiplatform.user roles/datastore.user; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:${SA}" --role "$role" \
    --condition None --quiet >/dev/null
done
# The web service only reads its secrets.
gcloud iam service-accounts describe "$WEB_SA" --project "$PROJECT" >/dev/null 2>&1 || \
  gcloud iam service-accounts create rippleops-web --project "$PROJECT" --display-name "RippleOps web"

echo "==> Secrets"
# put_secret NAME VALUE: create the secret, or add a version when a new value is given.
put_secret() {
  if ! gcloud secrets describe "$1" --project "$PROJECT" >/dev/null 2>&1; then
    printf '%s' "$2" | gcloud secrets create "$1" --project "$PROJECT" --replication-policy automatic --data-file=- >/dev/null
  elif [ -n "$2" ]; then
    printf '%s' "$2" | gcloud secrets versions add "$1" --project "$PROJECT" --data-file=- >/dev/null
  fi
}
grant() { gcloud secrets add-iam-policy-binding "$1" --project "$PROJECT" --member "serviceAccount:$2" \
  --role roles/secretmanager.secretAccessor >/dev/null; }
if gcloud secrets describe rippleops-api-shared-key --project "$PROJECT" >/dev/null 2>&1; then
  put_secret rippleops-api-shared-key "${API_SHARED_KEY:-}"
else
  put_secret rippleops-api-shared-key "${API_SHARED_KEY:-$(openssl rand -hex 24)}"
fi
grant rippleops-api-shared-key "$SA"
WEB_SECRETS="API_SHARED_KEY=rippleops-api-shared-key:latest"
for pair in "APP_PASSWORD rippleops-app-password" "JUDGE_PASSWORD rippleops-judge-password"; do
  read -r var secret <<<"$pair"
  value="${!var:-}"
  if [ -n "$value" ] || gcloud secrets describe "$secret" --project "$PROJECT" >/dev/null 2>&1; then
    put_secret "$secret" "$value"
    grant "$secret" "$WEB_SA"
    WEB_SECRETS="${WEB_SECRETS},${var}=${secret}:latest"
  fi
done
grant rippleops-api-shared-key "$WEB_SA"

echo "==> Deploying API"
# State is written through to Firestore; one instance keeps the in-memory cache and running
# agent workflows in one place.
gcloud run deploy rippleops-api --quiet --project "$PROJECT" --region "$REGION" --source "$ROOT/apps/api" \
  --service-account "$SA" --allow-unauthenticated --min-instances 1 --max-instances 1 --memory 2Gi --timeout 600 \
  --set-env-vars "APP_ENV=production,DATA_BACKEND=bigquery,GOOGLE_CLOUD_PROJECT=${PROJECT},GOOGLE_CLOUD_LOCATION=${REGION},BIGQUERY_DATASET=${DATASET},GEMINI_MODEL=${GEMINI_MODEL},GEMINI_LOCATION=${GEMINI_LOCATION},GOOGLE_GENAI_USE_VERTEXAI=true,STATE_BACKEND=firestore${DEMO_GUARDRAIL_TEST:+,DEMO_GUARDRAIL_TEST=${DEMO_GUARDRAIL_TEST}}" \
  --set-secrets "API_SHARED_KEY=rippleops-api-shared-key:latest"
API_URL="$(gcloud run services describe rippleops-api --project "$PROJECT" --region "$REGION" --format 'value(status.url)')"

echo "==> Deploying web"
gcloud run deploy rippleops-web --quiet --project "$PROJECT" --region "$REGION" --source "$ROOT/apps/web" \
  --service-account "$WEB_SA" --allow-unauthenticated --set-env-vars "API_BASE_URL=${API_URL}" \
  --set-secrets "$WEB_SECRETS"
WEB_URL="$(gcloud run services describe rippleops-web --project "$PROJECT" --region "$REGION" --format 'value(status.url)')"

# Browsers only call the web service; restrict API CORS to it.
gcloud run services update rippleops-api --project "$PROJECT" --region "$REGION" \
  --update-env-vars "CORS_ORIGINS=${WEB_URL}" >/dev/null

echo "==> Smoke test"
curl -fsS "${API_URL}/api/health" && echo
curl -fsS -o /dev/null -w "web: HTTP %{http_code}\n" "${WEB_URL}/"
echo "RippleOps is live at ${WEB_URL}"
