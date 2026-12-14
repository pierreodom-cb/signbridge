@AGENTS.md

# SignBridge: working rules for Claude sessions

**Context first.** Product decisions (ICPs, moat, roadmap, Deaf-led principles) live in the Cookbook workspace
"SignBridge" (id `624d44af-36a9-44f6-a977-99809fab2994`). Read `00-overview/game-plan.md` and
`engineering/changelog.md` there before starting larger work.

**Shipping**
- Before every push: `npm run check` (lint, type-check, tests). Pushing `main` deploys to production
  (https://signbridgev1.vercel.app, ~30 s); other branches get preview URLs. Builds run lint + tests first, so a
  failing check blocks the deploy.
- After every commit and push: append an entry to `engineering/changelog.md` in the Cookbook workspace (what
  changed, why, how it was verified).
- Verify user-visible changes in the browser before saying they work; say plainly what could not be tested
  (real camera, real phone, glasses).

**Database** (Supabase project `riqbixzbeanladzhtuwh`): make changes as migrations, then copy the SQL into
`supabase/schema-*.sql` so the files describe the live database. Test row-level security with real inserts as a
signed-in role inside a transaction that rolls back. Archive rather than delete data unless told otherwise.

**Design:** follow `docs/design.md` for anything people see. Nothing covers a signer.

**Recognition and data rules**
- One sign per take, signed once and only once: no phrases, no repeats (repetition changes meaning in ASL).
- The camera learns only from takes with `consent_training = true`; Deaf and hard-of-hearing approvals count double.
- Engine changes: `npm test`, plus `npm run eval` once the community has recorded takes.
- No real signer data in the repo: tests use synthetic hands (`tests/synthetic.ts`).
