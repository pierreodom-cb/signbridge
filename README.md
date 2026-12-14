# 🤟 SignBridge

**One open, community-verified source of truth for the world's sign languages.** Built at Supabase Builder Day, Austin.

There are 300+ sign languages (ASL, LSQ, LSM, BSL, LSF, Auslan, Libras…) and no shared, verified dictionary across them.
SignBridge links every sign to a language-neutral *meaning*, so "hello" in ASL, LSQ and LSM sits side by side, and the
Deaf community fills and verifies the gaps.

## Features
- **Text → sign translator**: type English, French or Spanish and get a gloss sequence with sign videos in the target sign language. Missing signs are highlighted, and one tap records them.
- **Camera translator** (`/camera`): point a phone at someone signing. MediaPipe hand tracking runs in the browser. Signs are cut at pauses (hands held still or lowered) and matched against the hand-landmark fingerprints of community recordings. Results show as captions and can be read aloud.
- **Contribute** (`/contribute`): record a sign from your webcam. The video goes to Supabase Storage, and its landmark fingerprint goes to Postgres.
- **Daily review** (`/review`): three signs a day. Each is answered "I sign it this way", "Valid, but I sign it differently" or "Not right", with an optional note that only the person who recorded it can read in the app.
- **Verification**: those answers drive `pending → verified / disputed` through a Postgres trigger. Deaf and hard-of-hearing answers count double, and no sign is verified without at least one of their approvals.
- **Coverage map** (`/coverage`): a meaning × language matrix that shows exactly where the gaps are.
- **Deaf culture & ASL grammar guide** (`/learn`).
- **Live feed**: new contributions appear instantly through Supabase Realtime.

## Supabase usage
| Feature | Used for |
|---|---|
| Database | `sign_languages`, `concepts`, `signs` (incl. `landmarks jsonb`), `sign_votes`, `match_terms()` RPC, score trigger, RLS |
| Storage | public `sign-videos` bucket; users write only to their own folder |
| Auth | anonymous sign-in on first contribution or vote |
| Realtime | live contribution feed (`postgres_changes` on `signs`) |

## Setup
1. Create a Supabase project. In the SQL editor, run `supabase/schema.sql` and then `supabase/seed.sql`.
2. Authentication → Sign In / Providers → turn on **Allow anonymous sign-ins**.
3. Copy `.env.example` to `.env.local` and fill in the project URL and the anon/publishable key.
4. `npm install && npm run dev`
5. Run the later schema files in order (`supabase/schema-*.sql`); they are the record of every migration.

## Editing and shipping
The repo is connected to Vercel, so **pushing is deploying**:

| You push to | What happens |
|---|---|
| `main` | Production deploy to https://signbridgev1.vercel.app (about 30 s) |
| any other branch | A preview deploy with its own URL, shown on the commit / pull request |

Edit from anywhere: a local clone, GitHub's web editor (press `.` on the repo page), Codespaces, or an AI agent.
Two safety nets keep a bad edit off the live site:
- **Build gate:** every build runs `npm run lint && npm test` first (`prebuild`). If either fails, the deploy
  fails and production stays on the last good version.
- **CI:** `.github/workflows/ci.yml` runs lint, type-check, tests and a production build on every push and PR.

Before pushing, run `npm run check` (lint + type-check + tests, a few seconds). Bigger changes: push to a branch,
open the preview URL, then merge to `main`.

| Command | What it does |
|---|---|
| `npm run dev` | Local app at http://localhost:3000 (uses `.env.local`) |
| `npm run check` | Lint, type-check, engine and backdrop tests |
| `npm test` | Tests only (`tests/`, synthetic hands: no real signer data in the repo) |
| `npm run eval` | Recognition accuracy on the live community takes (needs network) |

**Database changes** are made as migrations in Supabase and copied into `supabase/schema-*.sql`, so the files
always describe the live database.

### Where things live
- `src/lib/engine.ts`: recognition (features, variant-aware matching, contrast learning, facial grammar). Pure TypeScript, tested in `tests/engine.test.ts`.
- `src/lib/vision.ts`: MediaPipe in the browser, clean background, auto backdrop, camera keep-alive.
- `src/lib/backdrop.ts`: backdrop colour choice (tested in `tests/backdrop.test.ts`).
- `src/lib/regions.ts`: regional versions: whose signs come first, and nearness between states (tested in `tests/regions.test.ts`). `src/app/api/region/` guesses the visitor's state from Vercel's network headers; nothing is stored.
- `src/app/contribute/`: recording (front, side 90°, front takes), publishing, a signer's own takes.
- `src/app/camera/`: the ASL → English translator. `src/app/hud/`: captions for glasses or a second screen.

### Recording rule: one sign per take, signed once
Each take is one sign, signed once and only once: hands down, sign the word one time, hands down. No phrases
(record each word as its own sign) and no repeats in a take: repetition changes meaning in ASL (CHAIR vs SIT,
"over and over"), so a repeat teaches the camera the wrong sign. A sign whose own movement repeats (CHAIR's double tap)
is signed the way it normally is. The recorder enforces this with a note, a phrase check and a long-take check.

## Honest scope
Word-by-word output is a *gloss*, not a full translation. Sign languages have their own grammar (topic–comment order,
facial grammar, classifiers, use of space). Recognition currently covers isolated signs that someone has recorded here.
Next steps: facial-grammar features, continuous signing, and community moderation roles for Deaf reviewers.
