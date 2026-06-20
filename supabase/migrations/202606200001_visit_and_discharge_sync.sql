-- Persist visit/discharge activity added to the mobile patient card and include
-- it in the version-checked offline sync contract.
alter table public.patients
  add column if not exists last_visited_at timestamptz,
  add column if not exists last_visited_by uuid references public.profiles(id),
  add column if not exists discharged_at timestamptz,
  add column if not exists discharged_by uuid references public.profiles(id);

-- Accounts created before the profile trigger was installed still need a
-- public profile before they can be assigned to a ward.
insert into public.profiles (id, full_name)
select id, coalesce(raw_user_meta_data ->> 'full_name', '')
from auth.users
on conflict (id) do nothing;

alter table public.audit_events drop constraint if exists audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check check (
  action in (
    'create', 'update', 'delete', 'urgency_override', 'brief_played',
    'visit_recorded', 'discharge', 'export_word', 'copy_summary', 'copy_detail'
  )
);

create index if not exists patients_ward_active_updated_idx
  on public.patients (ward_id, updated_at desc)
  where deleted_at is null and discharged_at is null;

create index if not exists patients_ward_discharged_idx
  on public.patients (ward_id, discharged_at desc)
  where discharged_at is not null;

create or replace function public.apply_patient_mutation(patient_record jsonb, expected_version integer)
returns public.patients
language plpgsql
security invoker
set search_path = ''
as $$
declare
  existing public.patients%rowtype;
  saved public.patients%rowtype;
  patient_id uuid := (patient_record ->> 'id')::uuid;
  patient_ward_id uuid := (patient_record ->> 'ward_id')::uuid;
  audit_action text := 'update';
begin
  if patient_id is null or patient_ward_id is null then
    raise exception 'patient id and ward id are required' using errcode = '22023';
  end if;

  select * into existing from public.patients where id = patient_id for update;

  if found then
    if existing.ward_id <> patient_ward_id then
      raise exception 'ward cannot be changed' using errcode = '22023';
    end if;
    if existing.version <> expected_version then
      raise exception 'version_conflict' using errcode = '40001';
    end if;

    if patient_record ? 'discharged_at'
      and (patient_record ->> 'discharged_at')::timestamptz is distinct from existing.discharged_at then
      audit_action := 'discharge';
    elsif patient_record ? 'last_visited_at'
      and (patient_record ->> 'last_visited_at')::timestamptz is distinct from existing.last_visited_at then
      audit_action := 'visit_recorded';
    elsif (patient_record ->> 'urgency')::public.urgency_level is distinct from existing.urgency then
      audit_action := 'urgency_override';
    elsif patient_record ? 'deleted_at'
      and (patient_record ->> 'deleted_at')::timestamptz is distinct from existing.deleted_at then
      audit_action := 'delete';
    end if;

    update public.patients set
      bed = patient_record ->> 'bed',
      fields = coalesce(patient_record -> 'fields', '{}'::jsonb),
      brief = patient_record ->> 'brief',
      urgency = (patient_record ->> 'urgency')::public.urgency_level,
      urgency_overridden = coalesce((patient_record ->> 'urgency_overridden')::boolean, false),
      last_visited_at = case when patient_record ? 'last_visited_at' then (patient_record ->> 'last_visited_at')::timestamptz else existing.last_visited_at end,
      last_visited_by = case
        when patient_record ? 'last_visited_at' and (patient_record ->> 'last_visited_at')::timestamptz is distinct from existing.last_visited_at then (select auth.uid())
        else existing.last_visited_by
      end,
      discharged_at = case when patient_record ? 'discharged_at' then (patient_record ->> 'discharged_at')::timestamptz else existing.discharged_at end,
      discharged_by = case
        when patient_record ? 'discharged_at' and (patient_record ->> 'discharged_at')::timestamptz is distinct from existing.discharged_at then (select auth.uid())
        else existing.discharged_by
      end,
      deleted_at = case when patient_record ? 'deleted_at' then (patient_record ->> 'deleted_at')::timestamptz else existing.deleted_at end,
      updated_by = (select auth.uid()),
      updated_at = now(),
      version = existing.version + 1
    where id = patient_id
    returning * into saved;
  else
    if expected_version <> 0 then
      raise exception 'version_conflict' using errcode = '40001';
    end if;

    insert into public.patients (
      id, ward_id, bed, fields, brief, urgency, urgency_overridden,
      last_visited_at, last_visited_by, discharged_at, discharged_by, deleted_at
    ) values (
      patient_id,
      patient_ward_id,
      patient_record ->> 'bed',
      coalesce(patient_record -> 'fields', '{}'::jsonb),
      patient_record ->> 'brief',
      (patient_record ->> 'urgency')::public.urgency_level,
      coalesce((patient_record ->> 'urgency_overridden')::boolean, false),
      (patient_record ->> 'last_visited_at')::timestamptz,
      case when patient_record ->> 'last_visited_at' is not null then (select auth.uid()) end,
      (patient_record ->> 'discharged_at')::timestamptz,
      case when patient_record ->> 'discharged_at' is not null then (select auth.uid()) end,
      (patient_record ->> 'deleted_at')::timestamptz
    ) returning * into saved;
    audit_action := 'create';
  end if;

  insert into public.audit_events (ward_id, patient_id, action, metadata)
  values (saved.ward_id, saved.id, audit_action, jsonb_build_object('version', saved.version));

  return saved;
end;
$$;

grant execute on function public.apply_patient_mutation(jsonb, integer) to authenticated;

