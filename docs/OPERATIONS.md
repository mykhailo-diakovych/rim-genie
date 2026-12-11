# Operations

How to configure, migrate, deploy, back up and troubleshoot Rim Genie. Items marked "to confirm" could not be determined from the repository and need checking against the live accounts.

## Environments

| Environment | Web app                                                                         | Database                                                                 | File storage                                                                   |
| ----------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Local       | `bun run dev`, http://localhost:3000                                            | Docker Postgres from `packages/db/docker-compose.yml` (port 5439)        | Your own MinIO or none                                                         |
| Production  | Vercel project `rim-genie-web` in the `RimGenie` team, https://app.rimgenie.com | Neon project `rimgenie`, branch `main`, database `neondb`, AWS us-east-1 | Cloudflare R2 (per the comment in the env file; to confirm bucket and account) |

### Accounts and where things live

- **Code:** Azure DevOps, organization `oranecole`, project `RimGenie Online`, repository `RimGenie-Web`. `main` is what runs in production.
- **Hosting:** Vercel team `RimGenie`, project `rim-genie-web` (framework TanStack Start, root directory `apps/web`). Build settings and environment variables live only in the Vercel dashboard; the repo has no `vercel.json`.
- **Database:** Neon, installed as a Vercel integration in the `RimGenie` team and billed through Vercel (Launch plan). Open it from Vercel > Storage > `rimgenie` > Open in Neon. The integration manages `DATABASE_URL`, `DATABASE_URL_UNPOOLED` and the `PG*` / `POSTGRES_*` variables on the project; do not edit them by hand, and do not use "Reset password" or "Rotate Neon Secrets" without redeploying straight after.
- **Domain:** `rimgenie.com` DNS is on Cloudflare. `app` is a CNAME to the target shown in Vercel > project > Domains, with proxy status **DNS only**. Vercel issues and renews the SSL certificate (Let's Encrypt). If the Cloudflare proxy is ever turned on, the zone or a Configuration Rule must use SSL mode Full (strict), and `/.well-known/acme-challenge/*` must reach Vercel uncached, or certificate renewal fails.
- **Redirect:** the old address `rim-genie-web.vercel.app` redirects (308) to `app.rimgenie.com` (Vercel > project > Domains).

There is no staging environment.

## Environment variables

All variables are read from `apps/web/.env` locally (the single env file) and from the hosting provider's environment settings in production. They are validated at startup by `packages/env/src/server.ts`; a missing required variable stops the app from starting. Never commit `.env` files (they are git-ignored).

| Variable               |  Required  | Default                            | Purpose                                                                                                                                                                                         |
| ---------------------- | :--------: | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`         |    yes     |                                    | Postgres connection string. Also used by drizzle-kit and the seed scripts.                                                                                                                      |
| `BETTER_AUTH_SECRET`   |    yes     |                                    | Secret for signing sessions and tokens. At least 32 characters.                                                                                                                                 |
| `BETTER_AUTH_URL`      |    yes     |                                    | Public base URL of the app (for example `https://app.example.com`). Used by Better Auth and to build links in emails (staff invite `/set-pin`, approval requests `/modification-requests/...`). |
| `CORS_ORIGIN`          |    yes     |                                    | Origin allowed by Better Auth (`trustedOrigins`). Normally the same as `BETTER_AUTH_URL`. Sign-in from any other domain fails with "Invalid origin".                                            |
| `NODE_ENV`             |     no     | `development`                      | `development`, `production` or `test`.                                                                                                                                                          |
| `RESEND_API_KEY`       |    yes     |                                    | Resend API key for all outgoing email.                                                                                                                                                          |
| `EMAIL_FROM`           |     no     | `Rim Genie <noreply@rimgenie.com>` | Sender address. The domain must be verified in Resend.                                                                                                                                          |
| `EASYSENDSMS_API_KEY`  |    yes     |                                    | EasySendSMS API key for all outgoing SMS.                                                                                                                                                       |
| `EASYSENDSMS_SENDER`   |     no     | `RimGenie`                         | SMS sender ID, at most 11 characters.                                                                                                                                                           |
| `S3_ENDPOINT`          | for proofs |                                    | S3-compatible endpoint URL (R2 account endpoint or MinIO URL).                                                                                                                                  |
| `S3_REGION`            |     no     | `auto`                             | Region for request signing. `auto` suits R2.                                                                                                                                                    |
| `S3_BUCKET`            | for proofs |                                    | Bucket holding job proof photos and videos.                                                                                                                                                     |
| `S3_ACCESS_KEY_ID`     | for proofs |                                    | Access key for the bucket.                                                                                                                                                                      |
| `S3_SECRET_ACCESS_KEY` | for proofs |                                    | Secret key for the bucket.                                                                                                                                                                      |

The `S3_*` variables are optional for startup, but without them technicians cannot upload proofs, and completing a job requires an "after" proof, so they are effectively required in production.

Because the browser uploads directly to the bucket with presigned URLs, the bucket needs a CORS rule that allows `PUT` and `GET` from the app's origin (to confirm the current R2 CORS settings).

No client-side (`VITE_*`) variables are used.

In production `BETTER_AUTH_URL` and `CORS_ORIGIN` are both `https://app.rimgenie.com`. If the domain ever changes, update both, redeploy, and add the new domain in Vercel before switching DNS.

## Database migrations

Schema lives in `packages/db/src/schema/*.ts`. Migrations are SQL files in `packages/db/src/migrations` with drizzle-kit's journal in `packages/db/src/migrations/meta`. The latest migrations are `0027_rim8_soft_delete.sql` (soft delete, admin approval type, job reversal columns) and `0028_rim8_approval_cancelled.sql`. Config: `packages/db/drizzle.config.ts`.

Workflow for a schema change:

1. Edit the schema files.
2. Generate a migration: `bun run db:generate`. Give it a readable name if you like (drizzle-kit `--name`), and review the generated SQL. Hand-written data fixes can be appended to the same file (see the `UPDATE` at the end of migration 0027).
3. Apply locally: `bun run db:migrate`. Check the app.
4. Commit the schema change, the SQL file and the updated `meta` files together.
5. Production: take a backup first (see below), then run the migration against the production database. Get the connection string from Neon > Connect, branch `main`, with **Connection pooling off** (migrations need a direct connection). This form asks for the string without echoing it or saving it in shell history:

   ```bash
   read -rs "DBURL?Paste DB URL: " && echo && cd packages/db && DATABASE_URL="$DBURL" bunx drizzle-kit migrate; cd ../..; unset DBURL
   ```

   drizzle-kit loads `apps/web/.env` through `dotenv`, which does not override a variable already set in the shell, so the inline `DATABASE_URL` wins. Run drizzle-kit directly in `packages/db` as above rather than through `bun run db:migrate`, so the variable is not lost on the way through Turborepo. Double-check which database you are pointing at before pressing enter.

6. Check the result in Neon > SQL Editor (branch `main`): `SELECT count(*) FROM drizzle.__drizzle_migrations;` should equal the number of entries in `meta/_journal.json`.

Rules:

- Never run `bun run db:push` against production. It applies the schema without a migration record and can drop columns or data. Use it only on throwaway local databases.
- Deploy code and migrations in a compatible order. For additive changes (new columns or tables) run the migration before deploying the code that uses it.
- Migrations are not run automatically on deploy. Neither the build nor `vercel-pipeline.yml` has a migration step, so running them is a manual step.
- Business records use soft delete (`deleted_at`), so normal app use does not lose data. A destructive migration is the main way to lose data, which is why the backup step matters.

## Building and deploying

- `bun run build` runs `vite build` in `apps/web`. In build mode the Nitro plugin is enabled (`apps/web/vite.config.ts`); Nitro is disabled in dev because its alpha dev server drops redirect `Location` headers.
- Nitro chooses its output preset from the build environment. A local build produces a Node server in `apps/web/.output` (preset `node-server`), started with `node apps/web/.output/server/index.mjs`. On Vercel, Nitro produces Vercel's build output instead.
- The source of truth is the Azure DevOps repository `RimGenie-Web`. Vercel has no built-in Git integration for Azure Repos, so production deploys run from Azure Pipelines (`vercel-pipeline.yml` in the repo root). Every push to `main` builds and deploys to production on Vercel, using the build settings and environment variables configured in the Vercel project. Pull requests do not deploy.
- Migrations are still a manual step. Apply them before merging code that depends on them (see [Database migrations](#database-migrations)).

### One-time pipeline setup

1. Azure DevOps: Organization settings > Extensions > Browse marketplace, install **Vercel Deployment Extension** (needs an organization admin).
2. Vercel: Account Settings > Tokens, create a token with access to the team that owns the project. Copy the Project ID (project > Settings > General, starts with `prj_`) and the Team ID (team > Settings > General, starts with `team_`).
3. Azure DevOps: Pipelines > New pipeline > Azure Repos Git > `RimGenie-Web` > Existing Azure Pipelines YAML file > `/vercel-pipeline.yml`.
4. Before saving, open **Variables** and add `VERCEL_TOKEN` (mark it secret), `VERCEL_PROJECT_ID` and `VERCEL_TEAM_ID`. Then **Run**.
5. Vercel: project > Settings > Git, disconnect any other Git repository so that only the pipeline deploys.

The Vercel token belongs to the person who created it. If that person leaves the `RimGenie` team, deploys start failing with an authorization error: create a new token from an account that stays on the team and replace `VERCEL_TOKEN` (Pipelines > `RimGenie-Web` > Edit > Variables).

A new Azure DevOps organization may have no free Microsoft-hosted agents. If the run fails with a parallelism error, request the free grant at https://aka.ms/azpipelines-parallelism-request (it can take a few business days) or buy one Microsoft-hosted parallel job. Until then, deploy manually from a checkout of `main`: `bunx vercel link` (once, choose the team and project), then `bunx vercel deploy --prod`.

- After changing environment variables in Vercel, redeploy for them to take effect.
- Logs: server errors are written with `console.error` (oRPC errors, `[email]` and `[sms]` failures). On Vercel they appear in the project's runtime logs.

Pre-deploy checklist:

1. `bun run check-types` and `bun run check` pass.
2. `bun run build` succeeds locally.
3. Pending migrations have been applied to production (after a backup).
4. New environment variables exist in the production environment.

## Scheduled jobs and cleanup

There is no scheduler or cron configuration in the repo. One maintenance script exists:

- `bun run proofs:cleanup` (`packages/api/src/scripts/cleanup-proofs.ts`) finds proof files belonging to invoices picked up more than 90 days ago (`PROOF_RETENTION_DAYS` in `proof.service.ts`), deletes each file from the bucket and marks the `job_proof` row deleted. It exits with code 1 if any file could not be deleted; running it again retries them.
- To preview without deleting, pass `--dry-run`, for example `bun run --cwd packages/api proofs:cleanup --dry-run`. The first line of output says "(dry run, nothing deleted)" when the flag reached the script.
- The script reads `apps/web/.env`, so to run it against production either point that file at production or set `DATABASE_URL` and the `S3_*` variables in the shell.
- To confirm: whether this is run on a schedule anywhere today. If not, run it monthly or set up a scheduled job (for example a scheduled Azure Pipeline or a cron on any machine with access to the database and bucket).

## Backups and restore

Neon keeps a point-in-time history of the database. On the current Launch plan the history window is 6 hours (Neon > project > Postgres > History retention), so it only covers very recent mistakes. Restore from Neon > Postgres database > Backup & Restore. Anyone with access to the `RimGenie` Vercel team can open the Neon console.

Before any risky change, such as a production migration, create a branch in Neon > Branches > Create branch, parent `main`, "Branch data and schema", with an auto-delete of at least 7 days. It is an instant full copy that costs storage only for later changes. For longer-term copies, take a manual `pg_dump` as below.

Manual logical backup with the PostgreSQL client tools (use a client version equal to or newer than the server):

```bash
# Full backup in custom format
pg_dump --format=custom --no-owner --no-privileges \
  --file="rim-genie-$(date +%Y%m%d-%H%M).dump" "$DATABASE_URL"
```

Restore into an empty database:

```bash
createdb rim_genie_restore            # or create a new database/branch in the provider console
pg_restore --no-owner --no-privileges --dbname="$RESTORE_DATABASE_URL" rim-genie-YYYYMMDD-HHMM.dump
```

Restore over an existing database (destroys its current contents):

```bash
pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$DATABASE_URL" rim-genie-YYYYMMDD-HHMM.dump
```

Notes:

- Always take a manual dump before running a production migration.
- Test restores occasionally into a scratch database and point a local app at it.
- The dump includes the `__drizzle_migrations` record (schema `drizzle`), so a restored database knows which migrations it has.
- Proof photos and videos live in the bucket, not in the database. Back them up separately if needed (to confirm whether R2 versioning or replication is enabled). Signatures are in the database.
- For the local Docker database: `docker exec rim-genie-postgres pg_dump -U postgres -Fc rim-genie > local.dump`.

## Rotating secrets

| Secret                                      | How to rotate                                                                                                    | Side effects                                                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                        | Generate a new 32+ character value, update it in production, redeploy.                                           | Existing sessions and outstanding tokens stop being valid; everyone signs in again.                         |
| `DATABASE_URL` password                     | Reset the role's password in the database provider, update the variable, redeploy.                               | Brief errors until the redeploy finishes.                                                                   |
| `RESEND_API_KEY`                            | Create a new key in Resend, update, redeploy, then revoke the old key.                                           | None if done in that order.                                                                                 |
| `EASYSENDSMS_API_KEY`                       | Generate a new key in EasySendSMS, update, redeploy, revoke the old one.                                         | None if done in that order.                                                                                 |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Create a new token in R2 (or the S3 provider) scoped to the bucket, update both, redeploy, delete the old token. | Presigned URLs issued with the old key stop working once it is deleted (they expire within an hour anyway). |

Update local `.env` files of anyone who uses production credentials, and never paste secrets into issues or chat.

## Troubleshooting

**"Location is required" on login.** The login form sends the chosen location in a header; the sign-in hook rejects requests without it. Make sure a location is selected. If the dropdown is empty, no active location exists: create one (README, "Create a location before the first login").

**"Your account has no location assigned" or "You are not assigned to this location".** The user has no row in `user_location`, or not for the chosen location. An admin fixes this on the Employees page. Admins themselves can sign in to any location.

**A new employee cannot set a PIN.** The invite link (`/set-pin?token=...`) is valid for 7 days and is built from `BETTER_AUTH_URL`. If the email never arrived, check Resend and the logs for "Employee invite email failed", then use "Resend invite" on the Employees page. An admin can also reset the PIN directly.

**Emails or SMS not arriving.** Look for `[email] failed` or `[sms] failed` lines in the server logs; they include the provider's reason (for EasySendSMS the error code). Common causes: unverified sender domain in Resend, wrong `EMAIL_FROM`, invalid or exhausted EasySendSMS key or credit, customer has no email or phone for the chosen channel. Failures after a recorded action (approval request, last job completed) do not undo the action; the user sees a warning and the record stays.

**Technician cannot complete a job.** Completion requires at least one "after" proof on the invoice. If uploads fail, check the `S3_*` variables ("File storage is not configured"), the bucket CORS rule, and file limits (images 10 MB, videos 500 MB and 5 minutes; JPEG, PNG, HEIC, MP4, MOV).

**"Too many wrong codes for this technician".** Five wrong technician codes lock that technician's code for 15 minutes. Wait, or have an admin reset the PIN.

**Cashier cannot send an invoice to the Technician.** If the invoice has a balance, a non-admin needs an approved admin approval request first ("Request Admin Approval"), or an admin sends it directly. If jobs already exist, it has already been sent.

**Cannot delete an invoice.** Only admins can, and only when the invoice has no payments and no jobs. Deleting returns the quote to the Floor as `pending`; nothing is physically removed.

**Payment refused.** Either the amount exceeds the balance, or the invoice is back with the Floor for a modification (it leaves the cashier queue until it is re-sent).

**A record "disappeared".** Most likely soft-deleted. Look for the row with `deleted_at IS NOT NULL` (and `deleted_by_id` on quotes and invoices). Deleted customers can be restored by an admin. For other tables, clearing `deleted_at` in the database restores the row; do it with care and check related rows (deleting a quote also soft-deletes its invoice, payments and jobs with the same `deleted_at`; deleting an invoice on its own is only possible when it has no payments or jobs).

**Seed did nothing.** `db:seed` skips if any user exists, and `db:seed:catalog` skips the bulk insert if `job_type` has rows. Use a fresh database (`bun run db:down`, which also removes the container; delete the `rim-genie_postgres_data` volume for a fully empty database) and run the migrations again.

**Generic server errors.** oRPC errors are logged by the interceptors in `apps/web/src/routes/api/rpc/$.ts`. The OpenAPI reference at `/api/rpc/api-reference` lists every procedure and its input schema, which helps when reproducing a call.
