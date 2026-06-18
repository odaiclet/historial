-- Historial cloud schema. Run with the Supabase CLI or SQL editor.
create type public.ward_role as enum ('resident', 'head_resident', 'admin');
create type public.urgency_level as enum ('rojo', 'amarillo', 'verde');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  professional_title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.wards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  facility_name text not null,
  created_at timestamptz not null default now()
);

create table public.ward_memberships (
  ward_id uuid not null references public.wards(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.ward_role not null default 'resident',
  created_at timestamptz not null default now(),
  primary key (ward_id, user_id)
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references public.wards(id) on delete restrict,
  bed text,
  fields jsonb not null default '{}'::jsonb,
  brief text,
  urgency public.urgency_level not null default 'amarillo',
  urgency_overridden boolean not null default false,
  created_by uuid not null default auth.uid() references public.profiles(id),
  updated_by uuid not null default auth.uid() references public.profiles(id),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint patient_fields_object check (jsonb_typeof(fields) = 'object')
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  ward_id uuid not null references public.wards(id) on delete restrict,
  patient_id uuid references public.patients(id) on delete set null,
  actor_id uuid not null default auth.uid() references public.profiles(id),
  action text not null check (action in ('create', 'update', 'delete', 'urgency_override', 'brief_played')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index patients_ward_updated_idx on public.patients (ward_id, updated_at desc) where deleted_at is null;
create index patients_ward_urgency_idx on public.patients (ward_id, urgency) where deleted_at is null;
create index audit_events_patient_idx on public.audit_events (patient_id, created_at desc);

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.wards enable row level security;
alter table public.ward_memberships enable row level security;
alter table public.patients enable row level security;
alter table public.audit_events enable row level security;

create function public.is_ward_member(check_ward_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ward_memberships
    where ward_id = check_ward_id and user_id = (select auth.uid())
  );
$$;
revoke all on function public.is_ward_member(uuid) from public;
grant execute on function public.is_ward_member(uuid) to authenticated;

create policy "Users read own profile" on public.profiles for select to authenticated
using ((select auth.uid()) = id);
create policy "Users update own profile" on public.profiles for update to authenticated
using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "Members read their wards" on public.wards for select to authenticated
using ((select public.is_ward_member(id)));

create policy "Members read ward memberships" on public.ward_memberships for select to authenticated
using ((select public.is_ward_member(ward_id)));

create policy "Members read ward patients" on public.patients for select to authenticated
using ((select public.is_ward_member(ward_id)));
create policy "Members create ward patients" on public.patients for insert to authenticated
with check (created_by = (select auth.uid()) and updated_by = (select auth.uid()) and (select public.is_ward_member(ward_id)));
create policy "Members update ward patients" on public.patients for update to authenticated
using ((select public.is_ward_member(ward_id)))
with check (updated_by = (select auth.uid()) and (select public.is_ward_member(ward_id)));

create policy "Members read ward audit" on public.audit_events for select to authenticated
using ((select public.is_ward_member(ward_id)));
create policy "Members append ward audit" on public.audit_events for insert to authenticated
with check (actor_id = (select auth.uid()) and (select public.is_ward_member(ward_id)));

-- Memberships are provisioned by a trusted admin/server process. The browser has no insert/update policy.
