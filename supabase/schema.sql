-- SignBridge: an open, community-verified dictionary of signs across sign languages.
-- Run this whole file once in the Supabase SQL editor, then run seed.sql.

-- ───────────── Tables ─────────────

-- One row per sign language (ISO 639-3 code as the key).
create table if not exists public.sign_languages (
  code        text primary key,           -- e.g. 'ase'
  abbr        text not null,              -- e.g. 'ASL'
  name        text not null,              -- e.g. 'American Sign Language'
  native_name text,
  region      text,
  flag        text,
  spoken_lang text                        -- dominant surrounding spoken language (en, fr, es…)
);

-- A language-neutral meaning ("hello"). Signs in every language hang off a concept.
create table if not exists public.concepts (
  id         bigint generated always as identity primary key,
  slug       text unique not null,
  english    text not null,
  category   text not null default 'general',
  aliases    text[] not null default '{}', -- lowercase words in other spoken languages: bonjour, hola…
  created_at timestamptz not null default now()
);

-- A concrete sign for a concept in one sign language. Video lives in Storage.
create table if not exists public.signs (
  id                  uuid primary key default gen_random_uuid(),
  concept_id          bigint not null references public.concepts(id) on delete cascade,
  language_code       text   not null references public.sign_languages(code),
  gloss               text   not null,
  variant             text,               -- regional variant, e.g. 'Montréal', 'Black ASL'
  handshape           text,
  location            text,
  movement            text,
  notes               text,
  video_path          text,               -- path inside the 'sign-videos' bucket
  source_url          text,
  license             text   not null default 'CC BY 4.0',
  contributor_id      uuid   default auth.uid() references auth.users(id) on delete set null,
  contributor_name    text,
  is_deaf_contributor boolean not null default false,
  score               int    not null default 0,
  status              text   not null default 'pending'
                       check (status in ('pending','verified','disputed')),
  created_at          timestamptz not null default now()
);

create index if not exists signs_concept_idx  on public.signs(concept_id);
create index if not exists signs_language_idx on public.signs(language_code);
create index if not exists signs_contributor_idx on public.signs(contributor_id);
create index if not exists concepts_aliases_idx on public.concepts using gin (aliases);

-- One vote per user per sign: +1 "this is correct", -1 "this is wrong".
create table if not exists public.sign_votes (
  sign_id    uuid not null references public.signs(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  value      smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (sign_id, user_id)
);
create index if not exists sign_votes_user_idx on public.sign_votes(user_id);

-- ───────────── Verification: votes drive status ─────────────

create or replace function public.recompute_sign_score()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := coalesce(new.sign_id, old.sign_id);
  s int;
begin
  select coalesce(sum(value), 0) into s from public.sign_votes where sign_id = target;
  update public.signs
     set score  = s,
         status = case when s >= 3 then 'verified'
                       when s <= -2 then 'disputed'
                       else 'pending' end
   where id = target;
  return null;
end;
$$;
revoke execute on function public.recompute_sign_score() from public, anon, authenticated;

drop trigger if exists sign_votes_score on public.sign_votes;
create trigger sign_votes_score
after insert or update or delete on public.sign_votes
for each row execute function public.recompute_sign_score();

-- ───────────── Text → concepts lookup (for the translator) ─────────────

create or replace function public.match_terms(terms text[])
returns setof public.concepts
language sql stable
set search_path = public
as $$
  select c.* from public.concepts c
  where lower(c.english) = any(terms) or c.aliases && terms;
$$;

-- ───────────── Row Level Security ─────────────

alter table public.sign_languages enable row level security;
alter table public.concepts       enable row level security;
alter table public.signs          enable row level security;
alter table public.sign_votes     enable row level security;

drop policy if exists "languages readable" on public.sign_languages;
create policy "languages readable" on public.sign_languages for select using (true);

drop policy if exists "concepts readable" on public.concepts;
create policy "concepts readable" on public.concepts for select using (true);
drop policy if exists "signed-in users add concepts" on public.concepts;
create policy "signed-in users add concepts" on public.concepts
  for insert to authenticated with check (true);

drop policy if exists "signs readable" on public.signs;
create policy "signs readable" on public.signs for select using (true);
drop policy if exists "contributors add signs" on public.signs;
create policy "contributors add signs" on public.signs
  for insert to authenticated
  with check (contributor_id = (select auth.uid()) and status = 'pending' and score = 0);
drop policy if exists "contributors delete own signs" on public.signs;
create policy "contributors delete own signs" on public.signs
  for delete to authenticated using (contributor_id = (select auth.uid()));

drop policy if exists "votes readable" on public.sign_votes;
create policy "votes readable" on public.sign_votes for select using (true);
drop policy if exists "users vote" on public.sign_votes;
create policy "users vote" on public.sign_votes
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "users change vote" on public.sign_votes;
create policy "users change vote" on public.sign_votes
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ───────────── Storage: public bucket for sign videos ─────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sign-videos', 'sign-videos', true, 52428800,
        array['video/webm','video/mp4','video/quicktime','image/gif'])
on conflict (id) do nothing;

-- Public bucket: files are served by public URL, so no broad SELECT policy (avoids listing the bucket).
drop policy if exists "users upload to own folder" on storage.objects;
create policy "users upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'sign-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ───────────── Realtime: live contribution feed ─────────────

do $$
begin
  alter publication supabase_realtime add table public.signs;
exception when duplicate_object then null;
end $$;

-- ───────────── Recognition: hand-landmark fingerprint of each recording ─────────────
-- 16 frames × 88 numbers (two hands × 21 landmarks, normalised), captured in the browser with MediaPipe.
alter table public.signs add column if not exists landmarks jsonb;

-- ───────────── Storage: users can read/delete their own files ─────────────
create policy "users delete own files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'sign-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "users read own files" on storage.objects
  for select to authenticated
  using (bucket_id = 'sign-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ───────────── Abuse limits ─────────────
update storage.buckets set file_size_limit = 10485760 where id = 'sign-videos';

drop policy if exists "contributors add signs" on public.signs;
create policy "contributors add signs" on public.signs
  for insert to authenticated
  with check (
    contributor_id = (select auth.uid())
    and status = 'pending' and score = 0
    and landmarks is not null
    and jsonb_typeof(landmarks) = 'array'
    and jsonb_array_length(landmarks) = 16
    and video_path like (select auth.uid())::text || '/%'
    and char_length(gloss) between 1 and 60
  );

alter table public.signs add constraint signs_text_lengths check (
  char_length(coalesce(notes, '')) <= 500
  and char_length(coalesce(variant, '')) <= 80
  and char_length(coalesce(contributor_name, '')) <= 60
  and char_length(coalesce(handshape, '') || coalesce(location, '') || coalesce(movement, '')) <= 240
);
alter table public.concepts add constraint concepts_english_length check (char_length(english) between 1 and 60);
