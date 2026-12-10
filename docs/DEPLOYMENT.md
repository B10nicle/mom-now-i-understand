# GitHub Pages preview

`CI and Pages` checks every push and pull request. Only `main` deploys, after unit/content tests, TypeScript, build, bundle audit, mock Playwright tests, PostgreSQL integration/concurrency tests and real Supabase multiplayer E2E all pass. A manual run is available in Actions.

The cloud E2E creates anonymous users, a room and game history in the dedicated preview project. It requires anonymous sign-ins and the test installer with draft content enabled. Never point it at production. Public preview configuration is in `deploy/supabase-public.json`; it contains a publishable browser key, not an administrative credential. `scripts/pages-env.mjs` rejects secret keys. Local `.env.local` stays ignored.

In repository Settings → Pages, select **GitHub Actions** as the source. Deploy uses the `github-pages` environment and a short-lived OIDC token; no personal access token or service-role key is stored in the workflow. Only `dist/` is uploaded; question catalogs, migrations and answer keys are excluded and audited.

Vite's relative base and hash routes support `/mom-now-i-understand/`, invitations and page reloads. Published URL: https://b10nicle.github.io/mom-now-i-understand/ .

This is a preview using unreviewed content. A passing deployment does not establish linguistic approval, 100-player load capacity or mobile/QR validation. The earlier multiplayer implementation is preserved in `archive/prototype/`; the active entry point uses the tested RPC adapter in `src/supabase-client.mjs`.

Existing preview installations through migration 004 must apply `supabase/migrations/005_game_flow.sql` in SQL Editor before deploying the 40-question client. Apply only that migration to an existing project, not the fresh-project installer. Migration 005 retains stored questions, answers and history; new games contain 40 scored questions. An already-open legacy position-0 card may finish, while future round introductions open question 1 directly. The last reveal of round 4 advances straight to the final saved rating.

Existing preview installations through migration 005 must also apply `supabase/migrations/006_content_review.sql`. It adds revision 2 for the snail/tea translation and two umbrella distractors, preserves original revisions and stored game snapshots, and is safe to retry. New games select the latest revision. This migration retains DRAFT status; it does not grant linguistic approval. Do not run the fresh-project installer against an existing project. After applying pending migrations, run the complete CI including SQL/concurrency and real Supabase E2E before publishing the updated preview.
