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
begin
  select * into existing from public.patients where id = patient_id for update;

  if found then
    if existing.version <> expected_version then
      raise exception 'version_conflict' using errcode = '40001';
    end if;
    update public.patients set
      bed = patient_record ->> 'bed',
      fields = coalesce(patient_record -> 'fields', '{}'::jsonb),
      brief = patient_record ->> 'brief',
      urgency = (patient_record ->> 'urgency')::public.urgency_level,
      urgency_overridden = coalesce((patient_record ->> 'urgency_overridden')::boolean, false),
      deleted_at = (patient_record ->> 'deleted_at')::timestamptz,
      updated_by = (select auth.uid()),
      updated_at = now(),
      version = existing.version + 1
    where id = patient_id returning * into saved;
  else
    if expected_version <> 0 then
      raise exception 'version_conflict' using errcode = '40001';
    end if;
    insert into public.patients (id, ward_id, bed, fields, brief, urgency, urgency_overridden, deleted_at)
    values (patient_id, patient_ward_id, patient_record ->> 'bed', coalesce(patient_record -> 'fields', '{}'::jsonb),
      patient_record ->> 'brief', (patient_record ->> 'urgency')::public.urgency_level,
      coalesce((patient_record ->> 'urgency_overridden')::boolean, false), (patient_record ->> 'deleted_at')::timestamptz)
    returning * into saved;
  end if;
  return saved;
end;
$$;

grant execute on function public.apply_patient_mutation(jsonb, integer) to authenticated;
