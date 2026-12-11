-- SignBridge part 2: external open-licensed clips, decipher queue, confirmations, teach-the-camera.
-- Run after schema.sql.

alter table public.signs add column if not exists video_url text;
alter table public.signs add column if not exists attribution text;
create unique index if not exists signs_video_url_uniq on public.signs(video_url) where video_url is not null;

alter table public.concepts add column if not exists label_fr text;
alter table public.concepts add column if not exists label_es text;

create table if not exists public.source_videos (
  id            uuid primary key default gen_random_uuid(),
  platform      text not null default 'youtube' check (platform in ('youtube','commons','other')),
  external_id   text not null,
  title         text not null,
  channel       text,
  language_code text references public.sign_languages(code),
  has_captions  boolean not null default false,
  license       text not null default 'Standard YouTube License (embedded, not re-hosted)',
  page_url      text not null,
  notes         text,
  created_at    timestamptz not null default now(),
  unique (platform, external_id)
);

create table if not exists public.video_translations (
  id                 uuid primary key default gen_random_uuid(),
  video_id           uuid not null references public.source_videos(id) on delete cascade,
  target_lang        text not null check (target_lang in ('en','fr','es')),
  start_seconds      int  not null default 0 check (start_seconds >= 0),
  end_seconds        int  check (end_seconds is null or end_seconds > start_seconds),
  text               text not null check (char_length(text) between 1 and 1000),
  translator_id      uuid default auth.uid() references auth.users(id) on delete set null,
  translator_name    text check (char_length(coalesce(translator_name,'')) <= 60),
  is_deaf_translator boolean not null default false,
  concept_id         bigint references public.concepts(id) on delete set null,
  confirmations      int not null default 0,
  created_at         timestamptz not null default now()
);
create index if not exists video_translations_video_idx on public.video_translations(video_id);
create index if not exists video_translations_translator_idx on public.video_translations(translator_id);
create index if not exists video_translations_concept_idx on public.video_translations(concept_id);
create index if not exists source_videos_lang_idx on public.source_videos(language_code);

create table if not exists public.translation_confirmations (
  translation_id uuid not null references public.video_translations(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (translation_id, user_id)
);
create index if not exists translation_confirmations_user_idx on public.translation_confirmations(user_id);

alter table public.source_videos enable row level security;
alter table public.video_translations enable row level security;
alter table public.translation_confirmations enable row level security;

create policy "source videos readable" on public.source_videos for select using (true);
create policy "translations readable" on public.video_translations for select using (true);
create policy "signed-in users translate" on public.video_translations
  for insert to authenticated with check (translator_id = (select auth.uid()));
create policy "translators delete own" on public.video_translations
  for delete to authenticated using (translator_id = (select auth.uid()));
create policy "confirmations readable" on public.translation_confirmations for select using (true);
create policy "users confirm others' translations" on public.translation_confirmations
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not exists (select 1 from public.video_translations t
                    where t.id = translation_id and t.translator_id = (select auth.uid()))
  );

create or replace function public.recount_confirmations()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.video_translations
     set confirmations = (select count(*) from public.translation_confirmations c where c.translation_id = coalesce(new.translation_id, old.translation_id))
   where id = coalesce(new.translation_id, old.translation_id);
  return null;
end $$;
revoke execute on function public.recount_confirmations() from public, anon, authenticated;
drop trigger if exists translation_confirmations_count on public.translation_confirmations;
create trigger translation_confirmations_count after insert or delete on public.translation_confirmations
for each row execute function public.recount_confirmations();

-- Teach the camera from an open clip: fills an empty fingerprint on external-video signs only.
create or replace function public.teach_sign(p_sign_id uuid, p_landmarks jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if (select auth.uid()) is null then raise exception 'sign in first'; end if;
  if jsonb_typeof(p_landmarks) <> 'array' or jsonb_array_length(p_landmarks) <> 16 then
    raise exception 'landmarks must be 16 frames';
  end if;
  update public.signs set landmarks = p_landmarks
   where id = p_sign_id and video_url is not null and landmarks is null;
  return found;
end $$;
revoke execute on function public.teach_sign(uuid, jsonb) from public, anon;
grant execute on function public.teach_sign(uuid, jsonb) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.video_translations;
exception when duplicate_object then null;
end $$;

-- Data: 6 uncaptioned signed videos (ASL/LSQ/LSM) and 18 LSF clips from Lingua Libre (CC0 / CC BY 3.0)
-- were imported into the live project; see the app's /decipher page and the home carousel.
