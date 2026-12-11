# 🤟 SignBridge

**One open, community-verified source of truth for the world's sign languages.** Built at Supabase Builder Day, Austin.

There are 300+ sign languages (ASL, LSQ, LSM, BSL, LSF, Auslan, Libras…) and no shared, verified dictionary across them.
SignBridge links every sign to a language-neutral *meaning*, so "hello" in ASL, LSQ and LSM sits side by side, and the
Deaf community fills and verifies the gaps.

## Features
- **Text → sign translator**: type English, French or Spanish and get a gloss sequence with sign videos in the target sign language. Missing signs are highlighted, and one tap records them.
- **Camera translator** (`/camera`): point a phone at someone signing. MediaPipe hand tracking runs in the browser. Signs are cut at pauses (hands held still or lowered) and matched against the hand-landmark fingerprints of community recordings. Results show as captions and can be read aloud.
- **Contribute** (`/contribute`): record a sign from your webcam. The video goes to Supabase Storage, and its landmark fingerprint goes to Postgres.
- **Verification**: ✓/✗ votes from signers drive `pending → verified / disputed` through a Postgres trigger. Deaf contributors are badged.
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
5. Deploy: import the repo in Vercel and add the same two env vars.

## Honest scope
Word-by-word output is a *gloss*, not a full translation. Sign languages have their own grammar (topic–comment order,
facial grammar, classifiers, use of space). Recognition currently covers isolated signs that someone has recorded here.
Next steps: facial-grammar features, continuous signing, and community moderation roles for Deaf reviewers.
