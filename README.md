# Rim Genie

Rim Genie is a web app for running a rim repair shop in Jamaica. Staff use it to quote work for walk-in customers, turn quotes into invoices, take payments, hand work to technicians, track rims on the premises (overnight, ready, missing, picked up) and report on revenue. It supports several shop locations and five staff roles.

Product requirements live in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) and the UI design system in [docs/DESIGN.md](docs/DESIGN.md).

## Documentation

| Document                                     | What it covers                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Packages, request lifecycle, roles, business flow, data model rules, integrations      |
| [docs/OPERATIONS.md](docs/OPERATIONS.md)     | Environment variables, migrations, deploying, backups, scheduled jobs, troubleshooting |
| [docs/USER-GUIDE.md](docs/USER-GUIDE.md)     | Task-oriented guide for each staff role                                                |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | Original product requirements                                                          |
| [docs/DESIGN.md](docs/DESIGN.md)             | Design tokens and UI conventions                                                       |
| [CLAUDE.md](CLAUDE.md)                       | Coding conventions used in this repo (Tailwind, buttons, comments)                     |

## Tech stack

- **Runtime and tooling:** Bun 1.3 (package manager and script runner), Turborepo, TypeScript (strict)
- **Web app:** TanStack Start (React 19, SSR, file-based routing), TanStack Query, TanStack Form, Tailwind CSS v4, Base UI, Sonner toasts, Recharts, Paraglide (UI strings, English only)
- **API:** oRPC (type-safe RPC plus an OpenAPI reference), Zod validation, Effect for service-layer error handling
- **Auth:** Better Auth (email/password, username/PIN, admin plugin for roles and bans)
- **Database:** PostgreSQL with Drizzle ORM and drizzle-kit migrations
- **Documents:** `@react-pdf/renderer` for quote, invoice and daily report PDFs; `exceljs` for Excel exports
- **Messaging:** Resend (email, templates built with react-email) and EasySendSMS (SMS)
- **File storage:** any S3-compatible bucket (Cloudflare R2 in production per the env file comment, MinIO locally) for job proof photos and videos
- **Lint and format:** oxlint and oxfmt

## Repository layout

```
apps/
  web/                 TanStack Start app (UI, server routes, oRPC endpoint)
    src/routes/        File-based routes (_app/* = signed-in pages, api/* = server endpoints)
    src/components/    UI by area (floor, cashier, technician, inventory, dashboard, manage, ...)
    messages/en.json   UI strings (Paraglide)
packages/
  api/                 oRPC routers, Effect services, PDF documents, email templates, scripts
  auth/                Better Auth instance and role permissions
  db/                  Drizzle schema, migrations, seed scripts, shared domain helpers
  env/                 Environment variable validation (@t3-oss/env-core)
  config/              Shared tsconfig
docs/                  Project documentation and the catalog price list (rim-genie-price-list.json)
```

## Prerequisites

- Bun 1.3.x (`packageManager` in `package.json` pins `bun@1.3.0`). Use Bun only, not npm, yarn or pnpm.
- Docker (for the local Postgres container)
- Accounts or keys for Resend and EasySendSMS. The app refuses to start without `RESEND_API_KEY` and `EASYSENDSMS_API_KEY` set, though any non-empty value is enough to boot locally (sending will then fail).
- Optional for local work on job proofs: an S3-compatible bucket such as MinIO. It is not part of `docker-compose.yml`, so you run it yourself.

## Local setup

1. Install dependencies:

   ```bash
   bun install
   ```

2. Create `apps/web/.env`. This is the only env file. The web app, the auth package, drizzle-kit and the seed scripts all read it. See the variable table in [docs/OPERATIONS.md](docs/OPERATIONS.md#environment-variables). For the local Docker database the connection string is:

   ```
   DATABASE_URL=postgresql://postgres:password@localhost:5439/rim-genie
   BETTER_AUTH_URL=http://localhost:3000
   CORS_ORIGIN=http://localhost:3000
   ```

   `BETTER_AUTH_SECRET` must be at least 32 characters (for example `openssl rand -base64 32`).

3. Start Postgres (container `rim-genie-postgres`, host port 5439):

   ```bash
   bun run db:start
   ```

4. Apply the migrations:

   ```bash
   bun run db:migrate
   ```

5. Seed demo users and sample data, then the service catalog and price list:

   ```bash
   bun run db:seed
   bun run --cwd packages/db db:seed:catalog
   ```

   `db:seed` does nothing if any user already exists. `db:seed:catalog` loads `docs/rim-genie-price-list.json` and skips the bulk insert if `job_type` already has rows. There is no root-level script for the catalog seed, so it is run from `packages/db`.

6. Create a location and assign users to it (see below). Login is impossible without this step.

7. Start the dev server:

   ```bash
   bun run dev
   ```

   The web app runs on **http://localhost:3000** (`server.port` in `apps/web/vite.config.ts`). Note that `CLAUDE.md` still mentions port 3001; the Vite config is what counts.

### Create a location before the first login

Every sign-in requires a location to be picked on the login form, and non-admin users can only sign in to locations they are assigned to. The seed script creates neither locations nor assignments, and locations can only be managed from inside the app (Manage > Locations, admin only). So on a fresh database, insert the first location by hand, for example with `bun run db:studio` or `psql`:

```sql
INSERT INTO location (id, name, address)
VALUES (gen_random_uuid()::text, 'Main', 'Kingston');

-- Let the seeded non-admin users sign in at that location
INSERT INTO user_location (user_id, location_id)
SELECT u.id, l.id FROM "user" u CROSS JOIN location l
WHERE u.role <> 'admin' AND l.name = 'Main';

UPDATE "user" SET location_id = (SELECT id FROM location WHERE name = 'Main');
```

After that, further locations and assignments are managed in the app (Manage > Locations and Employees).

### Signing in

The login page has two tabs. The email tab takes email plus password. The staff tab takes Employee ID (username) plus a 4-digit PIN, for staff whose password is a PIN, such as technicians. Both tabs require a location.

`bun run db:seed` also creates demo users, three customers, two quotes, one invoice with a payment and two jobs. It is for local development only and must never be run against production.

## Common scripts

Run from the repo root.

| Script                                      | What it does                                                                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run dev`                               | Start all apps in dev mode (web on port 3000)                                                                                                  |
| `bun run build`                             | Production build (Vite + Nitro, output in `apps/web/.output`)                                                                                  |
| `bun run check-types`                       | TypeScript check across packages                                                                                                               |
| `bun run check`                             | oxlint, then oxfmt (writes formatting fixes)                                                                                                   |
| `bun run db:start` / `db:stop` / `db:down`  | Start, stop or remove the local Postgres container                                                                                             |
| `bun run db:generate`                       | Generate a migration from schema changes                                                                                                       |
| `bun run db:migrate`                        | Apply pending migrations                                                                                                                       |
| `bun run db:studio`                         | Open Drizzle Studio                                                                                                                            |
| `bun run db:push`                           | Push schema without a migration. Local throwaway databases only                                                                                |
| `bun run db:seed`                           | Seed demo users and sample data                                                                                                                |
| `bun run --cwd packages/db db:seed:catalog` | Seed job types, vehicle sizes, colors and prices from the price list                                                                           |
| `bun run proofs:cleanup`                    | Delete proof files of invoices picked up more than 90 days ago (see [OPERATIONS](docs/OPERATIONS.md#scheduled-jobs-and-cleanup) for a dry run) |

There is no automated test suite in this repo.
