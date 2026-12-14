-- SignBridge: three-a-day review with objection notes, and a strict Deaf-led approval rule.
-- Applied to the live project on 2026-12-14 as migration `daily_review_answers`.

-- ───────────── What a reviewer said, not just up or down ─────────────
-- mine  = "I sign it this way"                  (value  1)
-- valid = "Valid, but I sign it differently"    (value  1): a regional or personal difference is not an error
-- wrong = "Not right", with an optional note    (value -1)
alter table public.sign_votes add column if not exists answer text;
alter table public.sign_votes add column if not exists note   text;
do $$ begin
  alter table public.sign_votes add constraint sign_votes_answer
    check (answer is null or (answer in ('mine', 'valid') and value = 1) or (answer = 'wrong' and value = -1));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.sign_votes add constraint sign_votes_note check (char_length(coalesce(note, '')) <= 500);
exception when duplicate_object then null; end $$;

-- Votes used to be readable by everyone, with user ids. Now people read only their own; everyone else sees totals.
drop policy if exists "votes readable" on public.sign_votes;
drop policy if exists "own votes readable" on public.sign_votes;
create policy "own votes readable" on public.sign_votes
  for select to authenticated using (user_id = (select auth.uid()));

-- Totals per sign. No user ids, no notes. Votes from before answers existed count as valid / wrong.
create or replace function public.sign_answers(p_sign_ids uuid[])
returns table (sign_id uuid, mine bigint, valid bigint, wrong bigint)
language sql stable security definer set search_path = public as $$
  select v.sign_id,
         count(*) filter (where v.answer = 'mine'),
         count(*) filter (where v.value = 1 and v.answer is distinct from 'mine'),
         count(*) filter (where v.value = -1)
    from public.sign_votes v
   where v.sign_id = any(p_sign_ids)
   group by v.sign_id
$$;
revoke execute on function public.sign_answers(uuid[]) from public;
grant execute on function public.sign_answers(uuid[]) to anon, authenticated;

-- Notes go only to the person who recorded the sign, without saying who wrote them.
create or replace function public.my_sign_notes()
returns table (sign_id uuid, note text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.sign_id, v.note, v.created_at
    from public.sign_votes v join public.signs s on s.id = v.sign_id
   where s.contributor_id = (select auth.uid()) and v.note is not null
   order by v.created_at desc
$$;
revoke execute on function public.my_sign_notes() from public, anon;
grant execute on function public.my_sign_notes() to authenticated;

-- ───────────── Verified always needs a Deaf or hard-of-hearing approval ─────────────
-- Removes the early exception that let a net five approvals verify a sign without one.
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
         status = case when w >= 3 and d >= 1 then 'verified'
                       when w <= -2 then 'disputed'
                       else 'pending' end
   where id = target;
  return null;
end $$;
revoke execute on function public.recompute_sign_score() from public, anon, authenticated;

update public.signs set status = 'pending' where status = 'verified' and deaf_approvals = 0;
