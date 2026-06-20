# Data and authentication architecture

## Decision

Use **Supabase** for the hosted backend:

- Supabase Auth for email/password initially, with MFA or SSO available later.
- Supabase-managed PostgreSQL as the cloud source of truth.
- PostgreSQL Row Level Security (RLS) to restrict records by ward membership.
- A local SQLite database in the packaged iOS/Android app for offline-first reads and queued writes.

The browser prototype uses `localStorage` only. The native iPhone implementation now lives in `mobile/` and uses persistent SQLite plus an outbox.

## Data flow

```text
Mobile UI
  -> SQLite repository (instant local read/write)
  -> outbox queue (pending mutations)
  -> authenticated Supabase API
  -> PostgreSQL + RLS (cloud source of truth)
```

Each patient record has a UUID, `ward_id`, timestamps, and an integer `version`. The phone writes locally first and queues a mutation. Background sync sends pending changes and pulls records newer than the last sync cursor. A version mismatch is surfaced as a conflict instead of silently overwriting another resident's work.

On iPhone, synchronization is triggered when the app launches, returns to usable connectivity, or receives an iOS background-processing window. Wi‑Fi is preferred. Reachable, non-expensive 4G/5G is also accepted. iOS decides when background work actually runs, so the outbox—not the background scheduler—is the durability guarantee.

## Tables

- `profiles`: one clinical profile per authenticated user, including professional title and selected service.
- `wards`: hospital service/ward boundary.
- `ward_memberships`: users, wards, and roles.
- `patients`: structured intake JSON, brief, urgency, last visit, discharge, ownership, and sync version.
- `audit_events`: append-only user actions required for traceability.

The executable cloud schema and version-checked sync RPC are in `supabase/migrations/`. See `docs/supabase-setup.md` for the hosted-project setup sequence.

## Local SQLite tables (next native milestone)

- `patients`: mirrors cloud patient columns and includes `sync_status`.
- `outbox`: mutation ID, entity ID, operation, payload, attempt count, and creation time.
- `sync_state`: ward ID and latest successful server cursor.
- `session_cache`: non-secret display metadata only. Authentication tokens belong in iOS Keychain/Android Keystore, not SQLite.

The implementation uses Expo SecureStore (iOS Keychain) for the Supabase session. Patient records remain in SQLite. SQLCipher should be enabled and validated before real clinical use; it requires a development/App Store build rather than Expo Go.

## Connecting a Supabase project

1. Create a Supabase project in an approved region and complete the required privacy/security review.
2. Run the SQL migration.
3. Create a ward and add users to `ward_memberships` using a trusted admin process.
4. Copy `.env.example` to `.env.local` and add the project URL and publishable key.
5. Restart the app. It automatically switches from clearly labeled demo login to Supabase Auth.

Never put a Supabase service-role key, model-provider secret, or database password in this app. Those belong only in trusted server-side infrastructure.

