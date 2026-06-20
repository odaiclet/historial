# Supabase setup for Historial

The repository already contains versioned SQL migrations for authentication profiles, wards, patient records, audit events, row-level security, conflict-aware synchronization, visit timestamps, and discharge timestamps.

## 1. Create the hosted project

Create a new Supabase project in an organization and region approved for the intended clinical deployment. Do not enter real patient information while using a personal or unreviewed project.

Keep these values available:

- Project reference from the dashboard URL.
- Project URL.
- Publishable key (`sb_publishable_...`).

Do not place the database password, secret key, or service-role key in the app or in any `VITE_*`/`EXPO_PUBLIC_*` variable.

## 2. Apply the migrations

The preferred workflow is the Supabase CLI. From the repository root:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --dry-run
npx supabase db push
```

The migrations run in filename order:

1. `202606170001_initial_schema.sql`
2. `202606170002_patient_sync_rpc.sql`
3. `202606200001_visit_and_discharge_sync.sql`

The dry run should show all three on a new project. Review that list before the real push.

## 3. Create the first account and ward

After migrations are applied, create the first resident through the app's sign-up screen or Dashboard → Authentication → Users. The database trigger creates the matching `profiles` row.

In Dashboard → SQL Editor, replace the three example values below and run:

```sql
with new_ward as (
  insert into public.wards (name, facility_name)
  values ('Ginecología y Obstetricia', 'NOMBRE DEL HOSPITAL')
  returning id
)
insert into public.ward_memberships (ward_id, user_id, role)
select id, 'AUTH-USER-UUID'::uuid, 'admin'::public.ward_role
from new_ward
returning ward_id;
```

Save the returned `ward_id`. Membership changes are intentionally admin-only and cannot be made from the phone app.

## 4. Connect the browser prototype

Create `.env.local` from `.env.example`:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
```

Restart `npm run dev`. The browser prototype will use real Supabase Auth, but patient persistence in this browser build remains local until its repository is switched from `localStorage` to Supabase.

## 5. Connect the native iPhone app

Create `mobile/.env` from `mobile/.env.example`:

```env
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
EXPO_PUBLIC_WARD_ID=THE_RETURNED_WARD_UUID
```

The native app writes to SQLite first and synchronizes its outbox when suitable connectivity returns.

## 6. Deploy the extraction function later

The clinical extraction function is independent of the database migrations:

```bash
npx supabase secrets set OPENAI_API_KEY=REPLACE_ME
npx supabase functions deploy extract-handoff
```

Set server secrets through Supabase only. Never put `OPENAI_API_KEY` in either mobile or browser environment files.

## Verification checklist

- Tables exist: `profiles`, `wards`, `ward_memberships`, `patients`, `audit_events`.
- RLS is enabled on all five tables.
- An unauthenticated request cannot read patients.
- A resident can read only patients from wards where they have a membership.
- `apply_patient_mutation` rejects an outdated `expected_version`.
- `last_visited_at` and `discharged_at` appear in `patients`.
- Creating a user creates a matching `profiles` row.

