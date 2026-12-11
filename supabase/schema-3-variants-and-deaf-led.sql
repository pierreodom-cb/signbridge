-- SignBridge Sprint 1: variant-aware recognition data + Deaf-led verification.
-- Applied to the live project as migration `sprint1_variants_deaf_led`.

-- ───────────── Signer profiles (private: only the owner can read them) ─────────────
create table if not exists public.profiles (
  user_id          uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name     text check (char_length(coalesce(display_name, '')) <= 60),
  region           text check (char_length(coalesce(region, '')) <= 80),
  signer_type      text check (signer_type in ('deaf','hard_of_hearing','coda','interpreter','fluent_hearing','learner')),
  consent_version  smallint not null default 1,
  consent_training boolean not null default false,  -- may takes be used to train recognition models?
  consent_public   boolean not null default true,   -- may takes appear in the public dictionary?
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "own profile read" on public.profiles;
create policy "own profile read" on public.profiles for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "own profile insert" on public.profiles;
create policy "own profile insert" on public.profiles for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ───────────── Signs: raw landmarks (re-featurisable), feature version, region, weighted score ─────────────
alter table public.signs add column if not exists raw_landmarks   jsonb;
alter table public.signs add column if not exists feature_version smallint not null default 1;
alter table public.signs add column if not exists region          text;
alter table public.signs add column if not exists weighted_score  numeric not null default 0;
alter table public.signs add column if not exists deaf_approvals  int     not null default 0;
alter table public.signs add column if not exists consent_training boolean not null default false;
do $$ begin
  alter table public.signs add constraint signs_region_length check (char_length(coalesce(region, '')) <= 80);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.signs add constraint signs_feature_version check (feature_version in (1, 2));
exception when duplicate_object then null; end $$;

drop policy if exists "contributors add signs" on public.signs;
create policy "contributors add signs" on public.signs
  for insert to authenticated
  with check (
    contributor_id = (select auth.uid())
    and status = 'pending' and score = 0 and weighted_score = 0 and deaf_approvals = 0
    and landmarks is not null
    and jsonb_typeof(landmarks) = 'array'
    and jsonb_array_length(landmarks) = 16
    and (raw_landmarks is null or (
      jsonb_typeof(raw_landmarks) = 'array'
      and jsonb_array_length(raw_landmarks) between 8 and 48
      and pg_column_size(raw_landmarks) < 262144))
    and video_path like (select auth.uid())::text || '/%'
    and char_length(gloss) between 1 and 60
  );

-- ───────────── Deaf-led verification: votes are weighted by who casts them ─────────────
-- Deaf / hard-of-hearing voters count 2, CODAs, interpreters and fluent hearing signers 1.5, everyone else 1.
-- A sign is verified at weighted score >= 3 AND with at least one Deaf/HoH approval
-- (or, while the community is small, 5+ plain approvals).
create or replace function public.voter_weight(p_user uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select case
    when signer_type in ('deaf','hard_of_hearing') then 2.0
    when signer_type in ('coda','interpreter','fluent_hearing') then 1.5
    else 1.0 end from public.profiles where user_id = p_user), 1.0)
$$;
revoke execute on function public.voter_weight(uuid) from public, anon, authenticated;

create or replace function public.recompute_sign_score()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  target uuid := coalesce(new.sign_id, old.sign_id);
  s int; w numeric; d int;
begin
  select coalesce(sum(v.value), 0),
         coalesce(sum(v.value * public.voter_weight(v.user_id)), 0),
         count(*) filter (where v.value = 1 and p.signer_type in ('deaf','hard_of_hearing'))
    into s, w, d
    from public.sign_votes v left join public.profiles p on p.user_id = v.user_id
   where v.sign_id = target;
  update public.signs
     set score = s, weighted_score = w, deaf_approvals = d,
         status = case when w >= 3 and (d >= 1 or s >= 5) then 'verified'
                       when w <= -2 then 'disputed'
                       else 'pending' end
   where id = target;
  return null;
end $$;
revoke execute on function public.recompute_sign_score() from public, anon, authenticated;

-- ───────────── Teaching from external clips: now stores raw landmarks + feature version ─────────────
drop function if exists public.teach_sign(uuid, jsonb);
create or replace function public.teach_sign(p_sign_id uuid, p_landmarks jsonb, p_raw jsonb default null, p_version smallint default 1)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if (select auth.uid()) is null then raise exception 'sign in first'; end if;
  if jsonb_typeof(p_landmarks) <> 'array' or jsonb_array_length(p_landmarks) <> 16 then
    raise exception 'landmarks must be 16 frames';
  end if;
  if p_raw is not null and (jsonb_typeof(p_raw) <> 'array' or jsonb_array_length(p_raw) not between 8 and 48
                            or pg_column_size(p_raw) >= 262144) then
    raise exception 'raw landmarks must be 8-48 frames';
  end if;
  if p_version not in (1, 2) then raise exception 'unknown feature version'; end if;
  -- Openly licensed external clips (CC0 / CC BY) may be used for training.
  update public.signs set landmarks = p_landmarks, raw_landmarks = p_raw, feature_version = p_version, consent_training = true
   where id = p_sign_id and video_url is not null and (landmarks is null or feature_version < p_version);
  return found;
end $$;
revoke execute on function public.teach_sign(uuid, jsonb, jsonb, smallint) from public, anon;
grant execute on function public.teach_sign(uuid, jsonb, jsonb, smallint) to authenticated;

-- ───────────── Recognition feedback (tap-to-correct): measures top-1 / top-5 in the wild ─────────────
create table if not exists public.recognition_feedback (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  concept_id  bigint references public.concepts(id) on delete cascade,
  chosen_rank smallint check (chosen_rank between 0 and 4),  -- null = "none of these"
  score       real,
  n_templates int,
  created_at  timestamptz not null default now()
);
create index if not exists recognition_feedback_user_idx on public.recognition_feedback(user_id);
create index if not exists recognition_feedback_concept_idx on public.recognition_feedback(concept_id);
alter table public.recognition_feedback enable row level security;
drop policy if exists "users add own feedback" on public.recognition_feedback;
create policy "users add own feedback" on public.recognition_feedback
  for insert to authenticated with check (user_id = (select auth.uid()));

-- Aggregate only (no per-user rows are exposed).
create or replace function public.recognition_stats()
returns table (total bigint, top1 numeric, top5 numeric)
language sql stable security definer set search_path = public as $$
  select count(*),
         round(avg((chosen_rank = 0)::int)::numeric, 3),
         round(avg((chosen_rank is not null)::int)::numeric, 3)
    from public.recognition_feedback
$$;
grant execute on function public.recognition_stats() to anon, authenticated;

-- ───────────── One-off data changes (applied 2026-12-10) ─────────────
-- • The founder's 21 hackathon ASL takes were re-processed from their stored videos with hands + body tracking
--   (feature_version 2, raw_landmarks filled) and marked consent_training = true (recorded to teach the camera).
-- • Openly licensed clips that were already taught are marked consent_training = true.

-- ───────────── Side view (90° turn) takes ─────────────
-- Front takes show location and movement across the body; a side take shows handshape depth, palm
-- orientation and how far the hand moves toward / away from the body.
alter table public.signs add column if not exists view text not null default 'front';
do $$ begin
  alter table public.signs add constraint signs_view check (view in ('front', 'side'));
exception when duplicate_object then null; end $$;
-- A side-view take points at the front take of the same sign by the same signer (multi-view pairs).
alter table public.signs add column if not exists paired_sign_id uuid references public.signs(id) on delete set null;
create index if not exists signs_paired_idx on public.signs(paired_sign_id);

drop policy if exists "contributors add signs" on public.signs;
create policy "contributors add signs" on public.signs
  for insert to authenticated
  with check (
    contributor_id = (select auth.uid())
    and status = 'pending' and score = 0 and weighted_score = 0 and deaf_approvals = 0
    and landmarks is not null
    and jsonb_typeof(landmarks) = 'array'
    and jsonb_array_length(landmarks) = 16
    and (raw_landmarks is null or (
      jsonb_typeof(raw_landmarks) = 'array'
      and jsonb_array_length(raw_landmarks) between 8 and 48
      and pg_column_size(raw_landmarks) < 262144))
    and video_path like (select auth.uid())::text || '/%'
    and char_length(gloss) between 1 and 60
    -- Qualify the new row: unqualified, paired_sign_id would bind to p's column inside the subquery.
    and (signs.paired_sign_id is null or exists (
      select 1 from public.signs p where p.id = signs.paired_sign_id and p.contributor_id = (select auth.uid())))
  );

-- ───────────── Confusions: what the camera guessed, and what told the two signs apart ─────────────
alter table public.recognition_feedback add column if not exists guessed_concept_id bigint references public.concepts(id) on delete set null;
alter table public.recognition_feedback add column if not exists aspect text;
do $$ begin
  alter table public.recognition_feedback add constraint recognition_feedback_aspect check (aspect is null or aspect in ('handshape', 'palm', 'location', 'movement', 'hands'));
exception when duplicate_object then null; end $$;

-- ───────────── Withdraw consent for all of a signer's takes (2026-12-11) ─────────────
create or replace function public.set_training_consent(p_consent boolean)
returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.profiles (user_id, consent_training) values (auth.uid(), p_consent)
    on conflict (user_id) do update set consent_training = excluded.consent_training, updated_at = now();
  update public.signs set consent_training = p_consent where contributor_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.set_training_consent(boolean) from public, anon;
grant execute on function public.set_training_consent(boolean) to authenticated;

-- ───────────── Reset to one sign per take, signed once (2026-12-11, migration archive_reset_one_sign_per_take) ─────────────
-- Several takes were whole phrases (HOW-ARE-YOU, I-NEED-WATER...), which taught the camera that single signs look like
-- them. Everything was ARCHIVED, not destroyed: all 24 ASL takes, the 19 seeded French Sign Language takes, 12 phrase
-- meanings (11 recorded + the seeded "nice to meet you") and 2 feedback rows tied to them. The archive tables
-- (signs_archive, concepts_archive, recognition_feedback_archive) have RLS on and no policies; videos stay in Storage.
-- To restore: insert the rows back from the archive tables (drop the archived_at / archive_reason columns).
