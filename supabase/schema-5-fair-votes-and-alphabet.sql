-- SignBridge: nobody approves their own sign, votes can't be moved or go stale, and the fingerspelled alphabet.

-- ───────────── One place that scores a sign ─────────────
-- Same rule as schema-4 (approved = weight ≥ 3 with at least one Deaf or hard-of-hearing approval). The signer's own
-- answer is never counted.
create or replace function public.rescore_sign(target uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s int; w numeric; d int;
begin
  select coalesce(sum(v.value), 0),
         coalesce(sum(v.value * public.voter_weight(v.user_id)), 0),
         count(*) filter (where v.value = 1 and p.signer_type in ('deaf','hard_of_hearing'))
    into s, w, d
    from public.sign_votes v
    join public.signs g on g.id = v.sign_id and g.contributor_id is distinct from v.user_id
    left join public.profiles p on p.user_id = v.user_id
   where v.sign_id = target;
  update public.signs
     set score = s, weighted_score = w, deaf_approvals = d,
         status = case when w >= 3 and d >= 1 then 'verified'
                       when w <= -2 then 'disputed'
                       else 'pending' end
   where id = target;
end $$;
revoke execute on function public.rescore_sign(uuid) from public, anon, authenticated;

-- A vote moved to another sign used to leave its score behind on the first one.
create or replace function public.recompute_sign_score()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then perform public.rescore_sign(old.sign_id); end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.sign_id <> old.sign_id) then perform public.rescore_sign(new.sign_id); end if;
  return null;
end $$;
revoke execute on function public.recompute_sign_score() from public, anon, authenticated;

-- Someone who answers first and says who they are later (or corrects it) is counted properly from then on.
create or replace function public.rescore_voter()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.signer_type is distinct from old.signer_type then
    perform public.rescore_sign(v.sign_id) from public.sign_votes v where v.user_id = new.user_id;
  end if;
  return null;
end $$;
revoke execute on function public.rescore_voter() from public, anon, authenticated;
drop trigger if exists profiles_rescore on public.profiles;
create trigger profiles_rescore after insert or update on public.profiles
  for each row execute function public.rescore_voter();

-- ───────────── Nobody answers for their own sign ─────────────
drop policy if exists "users vote" on public.sign_votes;
create policy "users vote" on public.sign_votes for insert to authenticated
  with check (user_id = (select auth.uid()) and not exists (
    select 1 from public.signs s where s.id = sign_votes.sign_id and s.contributor_id = (select auth.uid())));
drop policy if exists "users change vote" on public.sign_votes;
create policy "users change vote" on public.sign_votes for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and not exists (
    select 1 from public.signs s where s.id = sign_votes.sign_id and s.contributor_id = (select auth.uid())));

-- ───────────── Things a new row could claim about itself ─────────────
-- A translation could be added with confirmations it never got.
drop policy if exists "signed-in users translate" on public.video_translations;
create policy "signed-in users translate" on public.video_translations for insert to authenticated
  with check (translator_id = (select auth.uid()) and confirmations = 0);
-- New words come in as community words, with an address that works.
drop policy if exists "signed-in users add concepts" on public.concepts;
create policy "signed-in users add concepts" on public.concepts for insert to authenticated
  with check (category = 'community' and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- ───────────── The fingerspelled alphabet ─────────────
-- Stored as "letter a", not "a", so looking up "I" or "a" in a sentence never finds a letter.
insert into public.concepts (slug, english, category)
select 'letter-' || l, 'letter ' || l, 'alphabet' from unnest(string_to_array('a b c d e f g h i j k l m n o p q r s t u v w x y z', ' ')) l
on conflict (slug) do nothing;

-- A contributed sign plays the contributor's own upload, never a link to a video somewhere else.
drop policy if exists "no outside videos" on public.signs;
create policy "no outside videos" on public.signs as restrictive for insert to authenticated
  with check (video_url is null);
