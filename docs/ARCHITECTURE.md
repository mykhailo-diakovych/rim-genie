# Architecture

This document explains how Rim Genie is put together and how the main business rules are enforced. File paths are relative to the repo root.

## Packages and responsibilities

| Package             | Path              | Responsibility                                                                                                                                                           |
| ------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `web`               | `apps/web`        | TanStack Start app. Pages under `src/routes/_app/*`, login under `src/routes/_auth/*`, server endpoints under `src/routes/api/*`.                                        |
| `@rim-genie/api`    | `packages/api`    | oRPC routers (`src/routers`), business logic as Effect services (`src/services`), PDFs (`src/pdf`), email templates (`src/emails`), maintenance scripts (`src/scripts`). |
| `@rim-genie/auth`   | `packages/auth`   | Better Auth instance: email/password, username (Employee ID + PIN), admin plugin (roles, bans), location check on sign-in.                                               |
| `@rim-genie/db`     | `packages/db`     | Drizzle schema (`src/schema/*`), migrations (`src/migrations`), seeds, shared domain helpers (`quote-status.ts`, `line-item.ts`, `discount.ts`, `format-date.ts`).       |
| `@rim-genie/env`    | `packages/env`    | Validates environment variables at startup (`src/server.ts`). `src/web.ts` defines no client variables today.                                                            |
| `@rim-genie/config` | `packages/config` | Shared `tsconfig.base.json`.                                                                                                                                             |

Internal packages are consumed as TypeScript source (no build step), through the `exports` maps in each `package.json`.

## Request lifecycle

1. The browser calls a procedure through the oRPC client in `apps/web/src/utils/orpc.ts`, usually via TanStack Query. On the server (SSR) the same client calls the router directly.
2. Requests arrive at `apps/web/src/routes/api/rpc/$.ts`. It tries the `RPCHandler` under `/api/rpc` first and then the `OpenAPIHandler` under `/api/rpc/api-reference` (an OpenAPI reference generated from the Zod schemas). Errors are logged with `console.error`.
3. `createContext` (`packages/api/src/context.ts`) builds the context for every call:
   - `session`: the Better Auth session read from the request cookies.
   - `locationId`: the active location. It comes from the `rim-genie-location` cookie, but only if that location exists, is not soft-deleted and (for non-admins) is assigned to the user in `user_location`. Otherwise it falls back to `user.location_id` (the user's primary location).
4. The procedure builder checks access (`packages/api/src/index.ts`):
   - `publicProcedure`: no session needed.
   - `protectedProcedure`: any signed-in user, else `UNAUTHORIZED`.
   - `requireRole(...)`: signed-in user with one of the listed roles, else `FORBIDDEN`.
   - `requireModule(...)`: signed-in user whose role has at least one of the listed modules (see Roles and access), else `FORBIDDEN`. Read from the database on every call.
   - `priceAdjustProcedure`: admins, or users whose `can_adjust_prices` flag is true. The flag is re-read from the database on every call so revoking it takes effect immediately.
5. The handler validates input with Zod and calls Drizzle directly or an Effect service. `runEffect` (`packages/api/src/services/run-effect.ts`) maps tagged service errors (for example `InvoiceHasPayments`, `PaymentExceedsBalance`) to `ORPCError` codes and user-facing messages.
6. The client shows errors through Sonner toasts wired into the QueryClient.

### Sign-in and location

The login forms send the chosen location in the `x-rim-genie-location` header. An `after` hook in `packages/auth/src/index.ts` runs for `/sign-in/email` and `/sign-in/username` and:

- rejects the sign-in (and deletes the new session) if no location was sent ("Location is required");
- for non-admins, rejects it if the user is not assigned to that location. A user with no assignments at all gets "Your account has no location assigned. Ask an administrator to assign one.";
- stamps `user.first_login_at` on the first successful sign-in;
- sets the `rim-genie-location` cookie for one year.

Admins may sign in to any location. The header lets signed-in users switch location (`apps/web/src/components/layout/app-header.tsx` rewrites the cookie).

### Non-RPC server routes

| Route                          | Purpose                         | Access             |
| ------------------------------ | ------------------------------- | ------------------ |
| `/api/auth/$`                  | Better Auth handler             | public             |
| `/api/quotes/$quoteId/pdf`     | Quote PDF                       | any signed-in user |
| `/api/invoices/$invoiceId/pdf` | Invoice PDF                     | any signed-in user |
| `/api/reports/daily/$date`     | Daily report PDF (`YYYY-MM-DD`) | admin only         |

## Roles and access

Roles are the `user_role` enum: `admin`, `floorManager`, `cashier`, `technician`, `manager`.

Access to the Floor, Cashier, Technician, Inventory and Customers sections is configurable per role in **Manage > Access**. The defaults live in `DEFAULT_ROLE_ACCESS` (`packages/db/src/access.ts`); the `role_access` table stores only the admin's overrides. Admin always has every section, and Employees, Manage and Daily report stay admin only. The `/_app` layout loads the current role's sections (`getAccess` server function) on every navigation; routes guard with `beforeLoad: requireModule(...)` (or `requireRoles(["admin"])`) and links use `useModuleAccess()` from `apps/web/src/lib/route-permissions.ts`. The API enforces the same rules independently through `requireModule(...)` procedures, so hiding a page is never the only protection.

The table shows the defaults:

| Area / page                                   |  admin  | floorManager | cashier | manager | technician |
| --------------------------------------------- | :-----: | :----------: | :-----: | :-----: | :--------: |
| Dashboard                                     |   yes   |     yes      |   yes   |   yes   |    yes     |
| Floor (quotes)                                |   yes   |     yes      |         |         |            |
| Cashier (invoices, payments)                  |   yes   |              |   yes   |   yes   |            |
| Technician (job board)                        |   yes   |              |         |  view   |    yes     |
| Inventory                                     |   yes   |     yes      |   yes   |   yes   |            |
| Customers                                     |   yes   |     yes      |   yes   |   yes   |            |
| Employees                                     |   yes   |              |         |         |            |
| Manage (catalog, pricing, loyalty, locations) |   yes   |              |         |         |            |
| Daily report                                  |   yes   |              |         |         |            |
| Modification / approval requests              | respond |              | create  | create  |            |

Details worth knowing:

- Technician actions (accept, complete, reverse, set due date, upload proofs) use `technicianProcedure` = admin or technician, whatever the Access settings say. Other roles with the Technician section (`jobBoardProcedure`) can view the board but cannot act on jobs.
- Editing and deleting customers uses `floorManagerProcedure`, i.e. the Floor section. The Customers section alone gives read access.
- Only admins can delete quotes and invoices, approve discounts, respond to modification and approval requests, and manage catalog, prices, employees and locations.
- Fixed-amount quote discounts are admin only. A floor manager entering a percentage discount creates a discount request for an admin (`discount.service.ts`, page `/discount-approvals/$requestId`).
- Dashboard attention badges are visible to everyone, but the lists behind them follow the sections above (`ATTENTION_LIST_MODULES` in `packages/api/src/routers/dashboard.ts`).
- Admins can always send an invoice to the Technician, even with a balance. Everyone else needs admin approval when there is a balance (see below).

## Main business flow

```
Floor: quote (draft) -> finalize -> send to cashier
   |                                    |
   |                                    v
   |                       Cashier: invoice, payments, receipts
   |                                    |
   |                    send to Technician (admin approval if balance > 0)
   |                                    v
   |                       Technician: accept -> complete (after-proof required)
   |                                    v
   |                       Inventory: overnight / missing / ready / picked up (signature)
   v
Dashboard and reports read all of the above
```

1. **Floor** (`packages/api/src/routers/floor.ts`). A floor manager picks or creates a customer and creates a quote. Creation requires a customer reason and the customer's signature on the disclaimer (stored in `terms_signature`). Lines are added in the quote generator; prices come from the catalog (see Pricing). VIP and loyalty discounts are applied automatically at creation. The quote can be sent to the customer by email (PDF attached) or SMS.
2. **Finalize** (`floor.quotes.finalize`). Needs at least one non-excluded line and a signed disclaimer. If the quote already has an invoice with payments, the new total cannot drop below what was paid.
3. **Send to cashier** (`InvoiceService.sendQuoteToCashier`). Only a `finalized` quote can be sent. This is the only place an invoice is created. Excluded (declined) lines stay on the quote but never become invoice lines. The quote moves to `completed`.
4. **Cashier** (`packages/api/src/routers/cashier.ts`). Lists invoices whose quote is in the cashier queue at the current location. Records payments (cash, credit card, debit card, bank transfer, cheque); a payment cannot exceed the balance and is refused while the invoice is back with the floor. Invoice status is derived: `unpaid`, `partially_paid` or `paid`. Receipts and payment reminders go by the customer's preferred channel (email or SMS).
5. **Send to Technician** (`JobService.sendToTechnician`). Creates one `job` row per invoice line. Refused if jobs already exist.
6. **Technician** (`packages/api/src/routers/technician.ts`). Accept a job with the technician's 4-digit code (their sign-in PIN; five wrong codes lock it for 15 minutes), optionally set a due date, upload "before" proofs, then complete. Completing requires at least one "after" proof on the invoice. When the last job of an invoice is completed, the customer is notified by email or SMS and admins get an in-app notification.
7. **Inventory** (`packages/api/src/routers/inventory.ts`). Tabs: Overnight, Ready For Pickup, Outstanding Balance, Missing, Picked Up. Jobs can be marked overnight (admins are notified) or missing. Pickup is per invoice: every job must be completed, the balance must be zero, and the customer signs on screen. One `job_pickup` row stores the signature and all jobs of the invoice are flagged picked up together.
8. **Dashboard and reports** (see below).

### Quote status machine

Statuses (`quote_status` enum, helpers in `packages/db/src/quote-status.ts`):

| Status                 | Meaning                                                                  | Editable | Can finalize |
| ---------------------- | ------------------------------------------------------------------------ | :------: | :----------: |
| `draft`                | New quote                                                                |   yes    |     yes      |
| `finalized`            | Total committed, ready to send to the cashier                            |   yes    |      no      |
| `pending`              | Back on the floor after an admin deleted its invoice                     |   yes    |     yes      |
| `pending_finalization` | Back on the floor after an approved modification request                 |   yes    |     yes      |
| `completed`            | Sent to the cashier (`SENT_TO_CASHIER_STATUS`). Read-only for every role |    no    |      no      |
| `in_progress`          | Present in the enum but not set by any code path today                   |    no    |      no      |

Transitions:

- `draft` / `pending` / `pending_finalization` -> `finalized` (Finalize)
- `finalized` -> `completed` (Send to Cashier; creates or re-syncs the invoice)
- `completed` -> `pending_finalization` (admin approves a modification request)
- `completed` -> `pending` (admin deletes the invoice)

Editability is enforced on the server by `assertQuoteEditable` in `quote.service.ts`, not only in the UI.

## Invoice modification and admin approval

Both flows use the table `invoice_modification_request` (`packages/db/src/schema/invoice-modification.ts`) with a `type` column:

| `type`               | Raised when                                                          | Effect of approval                                                                                                 |
| -------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `modification`       | A cashier or manager wants the floor to change an invoice            | Quote moves `completed` -> `pending_finalization`, invoice leaves the cashier queue and returns to the Floor queue |
| `send_to_technician` | An invoice with an outstanding balance needs to go to the Technician | Jobs are created for every invoice line in the same transaction                                                    |

Rules (`packages/api/src/services/invoice-modification.service.ts`):

- Requests are created by roles with the Cashier section (`cashierProcedure`; by default admin, cashier, manager) and assigned to one active (not banned) admin chosen in the dialog. Only that admin can approve or reject, on `/modification-requests/$requestId`.
- A partial unique index (`invoice_modification_request_one_pending` on `invoice_id, type WHERE status = 'pending'`) allows at most one pending request of each type per invoice.
- A `modification` request requires the invoice to be in the cashier queue. A `send_to_technician` request is refused if jobs already exist or the balance is zero.
- Non-admins cannot send an invoice with a balance to the Technician unless an approved `send_to_technician` request exists (`TechnicianApprovalRequired`). Admins bypass the approval (`bypassApproval` in `cashier.jobs.sendToTechnician`).
- The assigned admin receives an in-app notification and an email with a link built from `BETTER_AUTH_URL`. If the email fails, the request stays recorded and the error is returned to the caller; nothing is rolled back.
- Both request types require the invoice to be in the cashier queue (quote status `completed`). Approving a `send_to_technician` request checks this again.
- A pending request is closed automatically with status `cancelled` when it can no longer be acted on: the invoice (or its quote) is deleted, or the jobs were created another way (an admin sent the invoice directly, or the balance was paid and the cashier sent it).
- Every step writes an `invoice_audit_event` row (`modification_requested`, `modification_approved`, `modification_rejected`, `technician_approval_requested`, `technician_approval_approved`, `technician_approval_rejected`, `refinalized`, `sent_to_cashier`, `deleted`, with line-level before/after details on re-send). The cashier invoice page shows this as the Invoice History.

When a modified quote is sent to the cashier again, `syncInvoiceFromQuote` updates the existing invoice in place: lines keep their ids so payments, jobs and history stay attached. Lines removed from the quote are removed from the invoice together with their jobs, but only while those jobs are still `pending`; a line whose job has started cannot be removed. New lines get jobs automatically if the invoice already had jobs. The total can never be set below what has already been paid.

## Soft delete policy

Business records are never hard-deleted. Tables with a `deleted_at` column:

- `quote` (plus `deleted_by_id`), `invoice` (plus `deleted_by_id`), `payment`, `job`, `customer`, `location`, `job_proof`
- Catalog and pricing: `service_price`, `job_type`, `job_type_exclusion`, `vehicle_size`, `powder_coat_color`, `brake_service_price`, `powder_coat_price`, `spot_polish_price`

Rules:

- Reads filter `deleted_at IS NULL`. Any new query on these tables must do the same.
- Catalog unique keys are partial unique indexes `WHERE deleted_at IS NULL` (migration `0027_rim8_soft_delete.sql`), so a deleted key can be created again.
- Deleting a quote (admin) soft-deletes the quote, its invoice, the invoice's payments and jobs in one transaction.
- Deleting an invoice (admin, only when it has no live payments and no live jobs) soft-deletes it, moves the quote back to `pending` and writes a `deleted` audit event. If that quote is later finalized and sent to the cashier again, the same invoice row is revived: `deleted_at` is cleared and its invoice date and creator are set to the re-send, so it appears in the current period like a new invoice.
- Deleting a customer (floor manager or admin) is only allowed without live invoices or jobs. Admins can list and restore deleted customers.
- Deleting a location is refused while employees have it as their primary location.
- Proof files are deleted from storage by admins or by the cleanup script, but the `job_proof` row stays with `deleted_at` set as an audit trail.

What is hard-deleted:

- Technical rows: `verification` (invite tokens, technician code attempt counters) and `user_location` links (replaced whenever an employee's locations are edited).
- Quote lines (`quote_item`) removed while editing a quote, and invoice lines plus their still-pending jobs removed by a re-send after modification (see above).
- Employees: `employees.delete` calls Better Auth `removeUser` and requires the employee to be deactivated first. Foreign keys with `ON DELETE restrict` (quotes, invoices, payments, jobs reference users) will block deleting anyone who has done work; deactivating is the normal path.

## Job reversal

A technician (or admin) can reverse an accepted or completed job with a reason and the technician code (`JobService.reverseJob`). The job goes back to `pending` with no technician and cleared timestamps, `reversed_at` and `reversal_reason` are set, and a `[REVERSED]: reason` line is appended to `special_notes`. Migration 0027 backfilled these columns from older notes, using the job's `updated_at` as the reversal date (approximate) and the last reason line. Reversed jobs can be filtered in the Completed Jobs report and the reason appears in its Excel export.

## Pricing

- Prices are stored in cents (integers) throughout. Currency shown to customers is JMD.
- Catalog tables (`packages/db/src/schema/pricing.ts`, `manage.ts`): `job_type` (with sections, parent groups and sub-types), `job_type_exclusion` (pairs that cannot be combined on a line), `vehicle_size`, `powder_coat_color`, `service_price` (rim and general services by job type, vehicle type, rim material and size range), `brake_service_price`, `powder_coat_price`, `spot_polish_price`, `pricing_config` (steel discount percent, truck markup percent).
- `packages/api/src/services/pricing.service.ts` is the single place prices are computed. `lookupPrice` prefers the most specific `service_price` row (vehicle type, then rim material, then narrowest size range). Aluminum is the base rate; steel discount and truck markup from `pricing_config` are applied unless a row is already specific to steel or trucks. Welding is priced per inch; powder coat per set or per rim; spot polish by size bucket (20 and under, 21 and above).
- `computeItemPrice` recomputes line prices on the server. Users with `can_adjust_prices` (and admins) can override a line price by hand; `price_overridden` records this.
- The initial catalog comes from `docs/rim-genie-price-list.json` via `db:seed:catalog`. After that, admins maintain it in Manage (Job Types, Vehicle Sizes, Colors, Pricing, Pricing Config).
- Discounts: VIP percentage from the customer record and a loyalty reward percentage (`loyalty_config`: purchase count or spend threshold) are applied when the quote is created. Further percentage discounts by floor managers go through admin approval; fixed-amount discounts are admin only.

## Dashboard, reports and exports

Revenue, invoice and Completed Jobs figures are scoped to the session's location; invoices created before the location column existed (`location_id IS NULL`) are shown at every location. The Active Jobs and Overnight Jobs cards count jobs at every location.

All dashboard procedures use `protectedProcedure`, so every signed-in role can open the dashboard, the Revenue Report and the exports. Restrict them (for example to `cashierProcedure`) if technicians or floor managers should not see revenue.

- **Overview tab** (`packages/api/src/routers/dashboard.ts`): four metric cards with change versus the previous period and a sparkline: Total Revenue (sum of live payments by payment date), Outstanding Invoices (unpaid or partially paid, in the cashier queue), Active Jobs (accepted or in progress), Overnight Jobs. Also a technician activity table, an "attention required" card (unassigned, overdue, missing, ready for pickup, unpaid) and the Latest Invoices table.
- **Revenue report** (`revenueReport` in `packages/api/src/routers/dashboard-reports.ts`): revenue is the sum of non-deleted payments grouped by **payment date**, not invoice date, by day, month or year. Period boundaries use the business time zone `America/Jamaica` (`BUSINESS_TIME_ZONE` in `packages/db/src/format-date.ts`), whatever time zone the browser is in. Each row shows invoices paid in that period, revenue and growth against the previous period; the total row compares the whole range with the equal-length range before it.
- **Completed Jobs tab**: one row per job that is completed, picked up, or tracked by Inventory as overnight or missing (the same jobs as the Inventory tabs). Filterable by date received (`job.created_at`, when the job reached the technician queue) or pickup date, job status (overnight, ready for pickup, outstanding balance, missing, picked up; same conditions as the Inventory tabs), payment status and reversed yes/no. "Job ID" is the invoice number, as on the Inventory cards; Total and Balance are the invoice's, so several jobs from one invoice repeat them.
- **Latest Invoices**: invoices in the cashier queue, filterable by invoice date or paid date (date of the last payment, only for fully paid invoices), payment status and a search on customer name or invoice number (`INV-0012`, `#12` or `12`).
- **Excel exports**: `revenueReportExport`, `completedJobsExport` and `latestInvoicesExport` build the workbook on the server with `exceljs` (`packages/api/src/lib/excel.ts`) using the same filters as the screen, without paging, and return it base64-encoded with a file name such as `revenue-report-YYYY-MM-DD.xlsx`. The browser turns it into a download.
- **Daily report** (admin, `/reports/daily`): a PDF for one day from `report.service.ts` and `pdf/daily-report-document.tsx`.

## PDFs

Generated server-side with `@react-pdf/renderer` in `packages/api/src/pdf`:

- Quote PDF (`quote-document.tsx`): downloaded from `/api/quotes/$quoteId/pdf` and attached to quote emails.
- Invoice PDF (`invoice-document.tsx`): `/api/invoices/$invoiceId/pdf`, the cashier's print action.
- Daily report PDF (`daily-report-document.tsx`).

The logo is embedded from `logo-data.generated.ts`, produced by `packages/api/scripts/generate-logo-data.ts`.

## Email and SMS

- **Email** (`email.service.ts`): Resend, sender `EMAIL_FROM`. Templates in `packages/api/src/emails`: quote, receipt, payment reminder, job completed, staff invite (link to `/set-pin`, valid 7 days), invoice modification or approval request. The logo is attached inline to every email.
- **SMS** (`sms.service.ts`): EasySendSMS REST API, sender ID `EASYSENDSMS_SENDER` (max 11 characters). Phone numbers are reduced to digits; `$` and `#` are stripped from text.
- Channel choice follows `customer.communication_preference` (`sms` by default, or `email`). Quote sending can override the channel.
- Failures are logged with an `[email]` or `[sms]` prefix. Where the business action has already happened (modification request created, job completed), a failed message is returned to the user as a warning and the action is not rolled back. Where the message is the action (send receipt, send reminder, send quote), the call fails.
- In-app notifications (`notification` table, bell in the header) cover inventory discrepancies, discount requests and outcomes, completed jobs, overnight jobs and modification requests.

## Job proofs and file storage

- Technicians upload photos (JPEG, PNG, HEIC, up to 10 MB) and videos (MP4, MOV, up to 500 MB and 5 minutes) as "before" proofs while working and "after" proofs when completing (`packages/api/src/lib/proof-limits.ts`; the byte limits are marked in code as defaults pending client confirmation).
- Upload is direct from the browser to the bucket with a presigned PUT URL valid 15 minutes. The server then checks the object exists (HEAD) before saving the `job_proof` row. Viewing uses presigned GET URLs valid one hour (`storage.service.ts`).
- Any S3-compatible endpoint works with path-style URLs (Cloudflare R2, MinIO). Without the `S3_*` variables, proof features fail with "File storage is not configured", and since completing a job requires an after proof, technicians cannot complete jobs.
- Proofs are kept for 90 days after the invoice is picked up and then removed by `bun run proofs:cleanup` (see OPERATIONS).
- Pickup and disclaimer signatures are stored as PNG data URLs in the database (`job_pickup.signature_data_url`, `terms_signature`), not in the bucket.

## Multi-location model

- `location` holds the shops. `user_location` links employees to the locations they may sign in to. `user.location_id` is the primary (fallback) location, set to the first assigned location.
- New quotes are stamped with the session's location, and the invoice inherits it from the quote. The Floor queue, Cashier queue and dashboard filter by the active location, and also show legacy rows with no location.
- Customers, the catalog, prices and employees are shared across locations.
- The technician job board and the inventory lists are not filtered by location in the current code. To confirm with the client whether that is intended.

## Data model notes

- Primary keys are text UUIDs generated in application code (`crypto.randomUUID()`); `quote_number` and `invoice_number` are serial integers shown as `QUO-0001` and `INV-0001`.
- Timestamps are stored as `timestamp` without time zone and treated as UTC (the revenue report converts with `AT TIME ZONE 'UTC' AT TIME ZONE 'America/Jamaica'`). Columns filled by `DEFAULT now()` use the database server's time zone, so the production database should run in UTC (to confirm on the hosted database). Display formatting uses `America/Jamaica`.
- Effect is used inside services for typed errors; routers call `runEffect` at the boundary.
