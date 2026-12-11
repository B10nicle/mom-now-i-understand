# GitHub Pages preview

`CI and Pages` checks every push and pull request. Only `main` deploys, after immutable migration checks, unit/content tests, TypeScript, build, bundle audit, mock Playwright tests, fresh/upgrade PostgreSQL integration/concurrency tests, application of pending database migrations and real Supabase multiplayer E2E all pass. A manual run is available in Actions.

Database migration setup and the one-time adoption procedure are in [MIGRATIONS.md](MIGRATIONS.md). The current preview project's `SUPABASE_DB_URL` Actions secret has been configured by its owner and tested; legacy migrations 001–006 were verified against a disposable reference and recorded in native migration history without replaying application SQL. Other environments must complete the same setup before deployment. Without these prerequisites, the migration job deliberately stops publication. Administrative credentials are used only by the main-branch migration job and never uploaded to Pages or exposed to pull requests; the temporary adoption workflow has been removed.

The cloud E2E creates anonymous users, a room and game history in the dedicated preview project. It requires anonymous sign-ins and the test installer with draft content enabled. Never point it at production. Public preview configuration is in `deploy/supabase-public.json`; it contains a publishable browser key, not an administrative credential. `scripts/pages-env.mjs` rejects secret keys. Local `.env.local` stays ignored.

In repository Settings → Pages, select **GitHub Actions** as the source. Deploy uses the `github-pages` environment and a short-lived OIDC token; no personal access token or service-role key is stored in the workflow. Only `dist/` is uploaded; question catalogs, migrations and answer keys are excluded and audited.

Vite's relative base and hash routes support `/mom-now-i-understand/`, invitations and page reloads. Published URL: https://b10nicle.github.io/mom-now-i-understand/ .

This is a preview using unreviewed content. A passing deployment does not establish linguistic approval, 100-player load capacity or mobile/QR validation. The earlier multiplayer implementation is preserved in `archive/prototype/`; the active entry point uses the tested RPC adapter in `src/supabase-client.mjs`.

Migration 005 retains stored questions, answers and history; new games contain 40 scored questions. An already-open legacy position-0 card may finish, while future round introductions open question 1 directly. The last reveal of round 4 advances straight to the final saved rating. Existing installations must reconcile their history before CLI deployment, rather than replay the fresh-project installer.

Migration 006 adds revision 2 for the snail/tea translation and two umbrella distractors and preserves original revisions and stored game snapshots. New games select the latest revision. This migration retains DRAFT status; it does not grant linguistic approval. Apply pending versions with `npm run db:deploy` after the adoption procedure. After applying migrations, the complete CI including SQL/concurrency and real Supabase E2E must pass before publishing the updated preview.
