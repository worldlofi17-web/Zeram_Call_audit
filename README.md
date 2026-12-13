# AuditPulse AI â€” BPO Call Quality Auditing Platform

Production-oriented, multi-tenant AI call quality auditing for BPOs. Upload call
metadata, transcribe recordings with Groq Whisper, audit transcripts
with Gemini, compute deterministic QA scores, raise evidence-aware alerts and
export client-ready Excel/CSV/PDF reports.

This repository is a **working full-stack application**, not a prototype:

- Next.js 16 (App Router) + React 19 + TypeScript UI
- Supabase PostgreSQL + Drizzle ORM (28 tables, FKs, tenant-scoped unique indexes)
- Persistent, lease-based job queue with a standalone worker script
- Groq Whisper + Gemini + SMTP integrations (HTTPX-equivalent `fetch`)
- Clearly-labelled simulation providers when credentials are absent
- 15+ screens: dashboard, clients, campaigns, uploads, calls, transcriptions,
  audits, parameters, prompt studio, alerts, reports, queue, integrations, users,
  activity logs, settings
- Role-based access (SUPER_ADMIN / CLIENT_ADMIN / QUALITY_ANALYST / VIEWER) and
  strict tenant isolation enforced on every API route

---

## 1. Quick start

```bash
cp .env.example .env        # then set DATABASE_URL and integration keys
npm install
npm run db:migrate:supabase # creates all 28 tables on an empty Supabase project
npm run dev                 # http://localhost:3000
```

On first request the app bootstraps **one** super admin and the default settings.
No demo clients, calls or audits are created. Configure the first admin (optional):

| Variable | Default (development) |
| --- | --- |
| `BOOTSTRAP_ADMIN_EMAIL` | `admin@auditpulse.ai` |
| `BOOTSTRAP_ADMIN_NAME` | `Platform Administrator` |
| `BOOTSTRAP_ADMIN_PASSWORD` | `Admin#2026` (empty in production) |

In production, set `BOOTSTRAP_ADMIN_PASSWORD` explicitly on the first boot, then
remove it. Create every other user through **Users** or the API. Existing
databases keep their current admin password; the defaults above only apply when
the `users` table is empty.

To remove the old demo workspace from the legacy MySQL source before importing:

```bash
npm run db:cleanup-demo
```

Production build:

```bash
npm run build
npm run start
node scripts/smoke-test.mjs # end-to-end checks against a running instance
```

---


## Supabase and Vercel deployment

1. In the Supabase dashboard, open **Connect ? Session pooler**. Put that URI with the database password in local `.env` as `MIGRATION_DATABASE_URL`.
2. For an empty project, run `npm run db:migrate:supabase`. To move existing MySQL rows, retain the local `MYSQL_*` source settings, pause writes to MySQL and run `npm run db:migrate:supabase -- --with-data` on the empty target. The script applies the schema and verifies every copied table's row count before committing. It uses a consistent, read-only MySQL snapshot.
3. For a schema-only setup through the dashboard, run [0000_initial.sql](supabase/migrations/0000_initial.sql) followed by [0001_allow_repeated_spreadsheet_calls.sql](supabase/migrations/0001_allow_repeated_spreadsheet_calls.sql) in the Supabase SQL Editor. For an existing database initialized with 0000, apply 0001 before deploying the updated app. The app uses its existing server-side authentication, and the migration enables RLS and revokes public API access on every app table.
4. In Vercel, set `DATABASE_URL` to the Supabase **Transaction pooler** URI. Set the existing app secrets, `APP_URL` to the deployed HTTPS address, and configure the STT, Gemini and SMTP settings. Use a strong `BOOTSTRAP_ADMIN_PASSWORD` only for a fresh database. Imported user accounts retain their existing password hashes.
5. Vercel Queues starts processing after an upload or retry. Set a random production `CRON_SECRET` to enable the daily recovery scan for older jobs or missed wake-ups. Vercel authenticates queue publishing automatically.

## 2. What is implemented

### Ingestion
- Drag & drop `.xlsx` / `.csv` (legacy `.xls` rejected with guidance).
- Server-side parsing (ExcelJS) and CSV parser; files are never dumped into the
  browser wholesale.
- Synonym-based column auto-mapping (`Recording Link`, `Audio URL`, `Call
  Recording`, â€¦ â†’ `recording_url`), manual override, sample template download.
- Required/optional validation, SSRF-safe URL validation, date/time and duration
  normalisation, failed-row CSV export, upload history and persistent jobs per imported call.
  Spreadsheet imports accept repeated recordings and external IDs, including re-uploads.

### Pipeline (persistent queue)
`fetch â†’ transcribe â†’ audit`, plus notification/webhook events.

- Jobs are claimed with `FOR UPDATE SKIP LOCKED`, a lease (`lease_until`),
  attempt counter and exponential-ish backoff. Stale leases are recovered after a
  worker restart. Pause/resume, retry one/all failed, cancel, live progress.
- STT: Groq Whisper (`POST https://api.groq.com/openai/v1/audio/transcriptions`, `Authorization: Bearer`) using `whisper-large-v3`. Optional `language` (never sends
  `"string"`/`"auto"`), configurable timeout/concurrency, retries for
  429/5xx/network, no endless retries for 400/401/422. The complete raw JSON is
  stored, plus searchable columns; the external `call_id` is kept separately.
- Quality gate before AI: empty/short transcript, repetitive hallucination loops,
  invalid Unicode, suspicious timestamps, low-confidence segments, VAD
  contradictions, zero-speech-with-text. Unreliable calls become
  `TRANSCRIPTION_REVIEW_REQUIRED`, never audited, never misuse-alerted.
- Audit: active client prompt + active parameters, PII redaction (emails,
  phones, card-like numbers), safe `{{variable}}` substitution, immutable safety
  rules, JSON-only Gemini call with retries, Pydantic-equivalent validation,
  evidence verification against the transcript, then deterministic scoring.

### Deterministic scoring
`Î£(weight Ã— earned/max) Ã· Î£(weight Ã— applicable) Ã— 100`

- `NOT_APPLICABLE` excluded from the denominator.
- `UNABLE_TO_EVALUATE` never treated as a pass.
- Coverage tracked separately; mandatory failures/low confidence force human review.
- Client score bands (90/80/70 defaults) and passing thresholds (client +
  campaign override). Every audit stores a configuration snapshot; editing
  parameters never rewrites history.

### Alerts & notifications
- Rule builder: trigger (critical violation, abusive language, compliance,
  score below, excessive silence, mandatory failure, transcription/audit/
  processing failure, review required), operator, threshold, severity,
  recipients/CC, immediate vs digest, cooldown, human approval.
- Alert de-duplication via a unique `dedupe_key` (rule + call + cooldown bucket);
  notification jobs are unique per `(alert, recipient, kind)` so retries never
  double-send. Email bodies never include full transcripts.
- Unreliable transcription/speaker attribution downgrades to a
  `REVIEW_REQUIRED` notification instead of a misconduct accusation.
- SMTP via Nodemailer; without credentials a labelled simulated outbox captures
  messages. Test email, delivery status, retry failed, acknowledge/resolve.

### Reports
Twelve report types (client/daily/weekly/monthly/agent/campaign/critical
violations/parameter failure/failed processing/transcript/coaching/compliance).

- Excel: summary sheet, styled headers, freeze panes, auto filters, column
  widths, score colouring, date formats, call-level + parameter + violation data,
  recommendations.
- PDF: branded header, KPI overview, findings tables, recommendations, page
  numbers.
- CSV: formula-injection-safe (`=`, `+`, `-`, `@` neutralised).
- Downloads are regenerated from live data with stored filters; tenant scope is
  enforced server-side.

### Prompt Studio
Create/edit/duplicate/activate/version/restore prompts, preview compiled text,
test against a real transcribed call or sample transcript, inspect structured
JSON, compare runs. Backend safety rules and output validation are independent of
client-editable prompts. `{{client_name}}`, `{{campaign_name}}`, `{{transcript}}`,
`{{segments}}`, `{{audio_metrics}}`, `{{vad}}`, `{{audit_parameters}}`,
`{{call_metadata}}`, `{{language}}` are substituted safely (no code execution).

### Security & privacy
Salted scrypt password hashing Â· HttpOnly JWT cookie sessions Â· server-side role
checks on every endpoint Â· tenant isolation in queries and exports Â· SSRF
validation for recording URLs and webhooks Â· HMAC-SHA256 webhook signatures Â·
SHA-256 API key hashes (plaintext shown once, last-used tracking, revocation) Â·
CSV formula-injection protection Â· PII redaction before AI Â· AI findings
validated against the transcript Â· pattern-based contact masking before Gemini Â· activity logging with redaction Â· secrets only in environment
variables (never `NEXT_PUBLIC_*`) Â· simulated providers always labelled.

### External client API
```
POST /api/v1/calls                 â†’ 202 { call_id, ref, status: "QUEUED" }
POST /api/v1/calls  (body.calls[]) â†’ bulk up to 100
GET  /api/v1/calls/{id}            â†’ call summary
GET  /api/v1/calls/{id}/status     â†’ pipeline status
GET  /api/v1/calls/{id}/transcription
GET  /api/v1/calls/{id}/audit
```
Authenticate with `x-api-key` (or Bearer). Keys are tenant-scoped; cross-client
IDs return 404. See the API Integration screen for copy-ready examples and
webhook management.

---

## 3. Configuration

See `.env.example`. Important variables:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Supabase Transaction pooler URI used by the app |
| `MIGRATION_DATABASE_URL` | Supabase Session pooler URI used for migration |
| `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | Legacy MySQL source for data import |
| `MYSQL_SSL` | Enable TLS (`true` for managed MySQL) |
| `JWT_SECRET` | Session signing secret (required in production) |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_PASSWORD` | First super admin created on boot |
| `GROQ_API_KEY`, `STT_TIMEOUT_SECONDS`, `STT_MAX_CONCURRENCY` | Groq Whisper speech-to-text |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_MAX_CONCURRENCY` | Gemini auditing (default `gemini-3.5-flash-lite`, configurable) |
| `SMTP_*` | Email delivery |
| `WORKER_TOKEN`, `WORKER_POLL_INTERVAL_SECONDS`, `MAX_JOB_RETRIES` | Queue worker |
| `MAX_UPLOAD_SIZE_MB` | Guardrails |

Without valid `GROQ_API_KEY` or `GEMINI_API_KEY` the app does **not** fabricate
results by default: calls fail with a clear "key not configured" reason so the
real audio is never audited against a fake transcript. For local demos you can
opt in to the labelled simulator with `ALLOW_SIMULATION=true`; simulated rows are
flagged `isSimulated` and surfaced with a banner in the UI. An empty or
obvious-placeholder key is treated as missing. No simulated result is ever presented as a live
provider result.

> **Shell env wins over `.env`.** Next.js does not override existing env vars. If you previously exported a placeholder, remove it (`Remove-Item Env:\GROQ_API_KEY` / `Remove-Item Env:\GEMINI_API_KEY` in PowerShell) or open a new terminal before running the app.

---

## 4. Queue worker

The local Next.js server starts a queue worker automatically. On Vercel, uploads and retries publish a wake-up to Vercel Queues. The consumer advances the same Postgres queue and schedules the next wake-up when a retry or expired lease becomes eligible.

For troubleshooting, use **Processing Queue** or run `node scripts/worker.mjs` with the configured `WORKER_TOKEN`.

Jobs survive restarts; leases expire and are reclaimed; no duplicate alerts.

---

## 5. Windows local workflow

```powershell
npm install
npm run db:migrate:supabase # once, after setting MIGRATION_DATABASE_URL
npm run dev                # first terminal
```

## 6. Tests

```bash
npm run build                 # type-safe production build
node scripts/smoke-test.mjs   # requires the app to be running
```

`scripts/smoke-test.mjs` verifies admin login, health, integration status, queue
stats, client listing, tenant isolation (when a client login is supplied), Excel
validation (when a client exists), a worker tick, report generation + export, and
API auth rejection. It is safe on a fresh install and never creates demo data.
Set `SMOKE_ADMIN_EMAIL` / `SMOKE_ADMIN_PASSWORD` (and optionally
`SMOKE_CLIENT_EMAIL` / `SMOKE_CLIENT_PASSWORD`) to match your database. External
STT/Gemini calls are only claimed to be tested when valid keys are configured and
the smoke test is run against a live provider; otherwise results come from the
labelled simulation providers.

---

## 7. Data model (27 tables)

`users`, `clients`, `agents`, `campaigns`, `client_api_keys`, `audit_parameters`,
`prompt_templates`, `prompt_versions`, `upload_batches`, `calls`,
`transcriptions`, `audits`, `audit_parameter_results`, `violations`,
`manual_audit_reviews`, `processing_jobs`, `job_attempts`, `alert_rules`,
`alerts`, `notification_jobs`, `notification_logs`, `email_templates`,
`generated_reports`, `webhook_endpoints`, `webhook_deliveries`,
`activity_logs`, `system_settings`.

Defined in `src/db/schema.ts`; apply with `npx drizzle-kit push` (or generate
migrations with `npx drizzle-kit generate`). UUID keys, UTC timestamps, JSON
columns for raw STT/Gemini payloads, tenant-scoped unique indexes, soft deletes
for clients/users.

---

## 8. Optional FastAPI reference mapping

The app runs on PostgreSQL. If you later want to port the domain model to
FastAPI, the request contracts map directly:

| This app | FastAPI reference |
| --- | --- |
| `src/lib/ai/stt.ts` | `services/stt_service.py` |
| `src/lib/ai/gemini.ts` | `services/gemini_service.py` |
| `src/lib/audit-engine.ts` | `services/quality_gate.py` + `audit_service.py` |
| `src/lib/pipeline.ts` | `workers/*_worker.py` + `processing_jobs` table |
| `src/lib/notifications.ts` | `services/email_service.py` + notification worker |
| `src/lib/reports.ts` | `services/report_service.py` (ReportLab/pandas) |
| `src/lib/excel.ts` | `services/excel_service.py` (pandas/OpenPyXL) |
| `src/app/api/**` | `app/routers/**` |
| `src/db/schema.ts` | SQLAlchemy models + Alembic migration |

Keep the same JSON fields and table names; swap Drizzle queries for SQLAlchemy
and `fetch` for HTTPX. Business rules (quality gate, scoring, evidence
validation, de-duplication, tenant isolation) are identical.

---

## 9. Honest limitations

- No demo recordings are shipped. Upload real public audio URLs to test playback
  and live STT end-to-end.
- Without valid STT/Gemini credentials the smoke test exercises the simulation
  providers, and the UI labels simulated results. Configure keys to run live
  integrations.
- Digest-mode emails are queued and labelled but the scheduler (daily/weekly
  digest trigger) should be wired to your cron/mail scheduler in production.



## Controlled pilot checks

Both the worker and Prompt Studio mask text before constructing Gemini requests, including transcript snippets, full text, template substitutions and scorecard instructions. They keep evidence timestamps and generic speaker labels. Only selected numeric audio metrics are sent. Raw words, VAD details, arbitrary call metadata, recording links and agent profile fields are omitted. Phone-like criterion IDs use temporary aliases mapped back locally. The legacy PII_REDACTION flag cannot disable this boundary.

Pattern matching covers common email addresses, phone-like sequences of eight or more digits and card-like strings. It can mask unrelated numeric IDs and miss spoken, obfuscated or split values, names and addresses. This is not anonymization. Raw audio still goes to the configured transcription service. Stored transcripts, authorized evidence, historical data and exports have separate access controls.

### Synthetic local regression (PowerShell)

Use a disposable checkout without environment files or live credentials. Start an empty local PostgreSQL database named pilot_qa on port 55437 with owner qa and roles anon and authenticated. Use local-only authentication. After npm ci, run the following in terminal one.

```powershell
$env:DATABASE_URL='postgres://qa@127.0.0.1:55437/pilot_qa'
$env:MIGRATION_DATABASE_URL=$env:DATABASE_URL
node scripts/migrate-supabase.mjs
$env:NEXT_TELEMETRY_DISABLED='1'
$env:NODE_OPTIONS='--require=./scripts/pilot-provider.cjs'
node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3096
```

Run in terminal two with the mock server ready.

```powershell
$env:DATABASE_URL='postgres://qa@127.0.0.1:55437/pilot_qa'
node --import tsx scripts/regression-pilot.ts
```

The fixture creates two tenants per run. Stop the server and close both terminals after testing. Never use the mock preload on a deployed server.

### Before admitting clients

- Verify the deployed Git SHA, migrations 0000 through 0002, and Client Admin menu selections. Custom menus require an explicit Coaching grant. This patch adds no migration or permission.
- Repeat both synthetic calls on isolated staging. Check PDF content, timestamps, redaction, a single Coaching task after duplicate reviewer submissions, and one UPLOAD_IMPORTED event per committed batch.
- Reconcile a single debit per scored, completed call at the configured rate. Pending calls incur no new charge until scored completion. Historical balances and old import events are left untouched.
