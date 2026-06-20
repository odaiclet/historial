-- A user's professional title is editable, but authorization roles remain in
-- ward_memberships and cannot be self-promoted from the client.
alter table public.profiles
  add column if not exists primary_ward_id uuid references public.wards(id) on delete set null;

create index if not exists profiles_primary_ward_idx
  on public.profiles (primary_ward_id)
  where primary_ward_id is not null;

alter table public.profiles drop constraint if exists profiles_professional_title_length;
alter table public.profiles add constraint profiles_professional_title_length
  check (professional_title is null or char_length(professional_title) <= 100);

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update to authenticated
using ((select auth.uid()) = id)
with check (
  (select auth.uid()) = id
  and (
    primary_ward_id is null
    or (select public.is_ward_member(primary_ward_id))
  )
);

