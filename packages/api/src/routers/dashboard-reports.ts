import { z } from "zod";
import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { AnyColumn, SQL } from "drizzle-orm";

import { db } from "@rim-genie/db";
import { BUSINESS_TIME_ZONE, formatBusinessDate } from "@rim-genie/db/format-date";
import {
  customer,
  invoice,
  invoiceItem,
  invoiceStatusEnum,
  job,
  jobPickup,
  payment,
} from "@rim-genie/db/schema";

import { adminProcedure, protectedProcedure } from "../index";
import {
  invoiceAtLocation,
  missingJob,
  readyForPickupJob,
  sentToCashierInvoice,
} from "../lib/classifications";
import { buildExcel, centsToDollars, type ExcelColumn } from "../lib/excel";
import { lastPaymentAt } from "../lib/invoice-queries";

const rangeSchema = z.object({
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
});

const pageSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(10),
});

function within(column: AnyColumn, from?: string, to?: string) {
  return and(
    from ? gte(column, new Date(from)) : undefined,
    to ? lte(column, new Date(to)) : undefined,
  );
}

function withinSql(value: SQL, from?: string, to?: string) {
  return and(
    from ? sql`${value} >= ${new Date(from).toISOString()}::timestamp` : undefined,
    to ? sql`${value} <= ${new Date(to).toISOString()}::timestamp` : undefined,
  );
}

function searchPattern(search?: string) {
  const term = search?.trim();
  if (!term) return null;
  return {
    pattern: `%${term.replace(/[\\%_]/g, "\\$&")}%`,
    invoiceNumber: /^(?:inv[\s-]*)?#?0*(\d{1,9})$/i.exec(term)?.[1],
  };
}

const livePayments = (locationId: string | null | undefined) =>
  and(
    isNull(payment.deletedAt),
    inArray(
      payment.invoiceId,
      db
        .select({ id: invoice.id })
        .from(invoice)
        .where(and(isNull(invoice.deletedAt), invoiceAtLocation(locationId))),
    ),
  );

const paidOnInvoice = sql<number>`coalesce((select sum(${payment.amount}) from ${payment} where ${payment.invoiceId} = ${invoice.id} and ${payment.deletedAt} is null), 0)::int`;

const PAYMENT_STATUS_LABEL: Record<(typeof invoiceStatusEnum.enumValues)[number], string> = {
  unpaid: "Unpaid",
  partially_paid: "Partially Paid",
  paid: "Paid",
};

const paymentStatusSchema = z.enum(["all", ...invoiceStatusEnum.enumValues]).default("all");

const groupBySchema = z.enum(["day", "month", "year"]);
type GroupBy = z.infer<typeof groupBySchema>;

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const revenueInput = z.object({
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  groupBy: groupBySchema.default("month"),
});

function zoneOffsetMs(at: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: BUSINESS_TIME_ZONE,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return local - at.getTime();
}

// Report dates are business calendar days, whatever time zone the browser is in.
function businessMidnight(date: string) {
  const guess = new Date(`${date}T00:00:00Z`);
  return new Date(guess.getTime() - zoneOffsetMs(guess));
}

function nextDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function periodLabel(period: string, groupBy: GroupBy) {
  const [year, month, day] = period.split("-").map(Number);
  if (groupBy === "year") return String(year);
  if (groupBy === "month") return `${MONTHS[month! - 1]} ${year}`;
  return `${MONTHS[month! - 1]!.slice(0, 3)} ${day}, ${year}`;
}

function growth(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

const localTime = (value: SQL | AnyColumn) =>
  sql`(${value} AT TIME ZONE 'UTC' AT TIME ZONE ${BUSINESS_TIME_ZONE})`;

async function revenueTotals(locationId: string | null | undefined, start: Date, end: Date) {
  const [row] = await db
    .select({
      invoices: sql<number>`count(distinct ${payment.invoiceId})::int`,
      revenue: sql<number>`coalesce(sum(${payment.amount}), 0)::bigint`.mapWith(Number),
    })
    .from(payment)
    .where(
      and(livePayments(locationId), gte(payment.createdAt, start), lte(payment.createdAt, end)),
    );
  return { invoices: row?.invoices ?? 0, revenue: row?.revenue ?? 0 };
}

async function revenueReport(
  input: z.infer<typeof revenueInput>,
  locationId: string | null | undefined,
) {
  const end = input.to ? new Date(businessMidnight(nextDay(input.to)).getTime() - 1) : new Date();
  let start = input.from ? businessMidnight(input.from) : null;
  if (!start) {
    const [first] = await db
      .select({
        min: sql<
          string | null
        >`to_char(min(${payment.createdAt}), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
      })
      .from(payment)
      .where(livePayments(locationId));
    start = first?.min ? new Date(first.min) : end;
  }

  const unit = sql.raw(`'${input.groupBy}'`);
  const step = sql.raw(`interval '1 ${input.groupBy}'`);
  const startLocal = localTime(sql`${start.toISOString()}::timestamp`);
  const endLocal = localTime(sql`${end.toISOString()}::timestamp`);
  const paymentLocal = localTime(payment.createdAt);

  // The extra leading period feeds the growth figure of the first row.
  const result = await db.execute<{ period: string; invoices: number; revenue: number }>(sql`
    WITH bounds AS (
      SELECT date_trunc(${unit}, ${startLocal}) AS first_period,
             date_trunc(${unit}, ${endLocal}) AS last_period
    ),
    periods AS (
      SELECT generate_series(first_period - ${step}, last_period, ${step}) AS period FROM bounds
    ),
    pays AS (
      SELECT date_trunc(${unit}, ${paymentLocal}) AS period, ${payment.amount} AS amount,
             ${payment.invoiceId} AS invoice_id
      FROM ${payment}, bounds
      WHERE ${livePayments(locationId)}
        AND ${paymentLocal} >= bounds.first_period - ${step}
        AND ${payment.createdAt} <= ${end.toISOString()}::timestamp
        AND (${payment.createdAt} >= ${start.toISOString()}::timestamp
             OR ${paymentLocal} < bounds.first_period)
    )
    SELECT to_char(periods.period, 'YYYY-MM-DD') AS period,
           count(DISTINCT pays.invoice_id)::int AS invoices,
           coalesce(sum(pays.amount), 0)::bigint AS revenue
    FROM periods LEFT JOIN pays ON pays.period = periods.period
    GROUP BY periods.period
    ORDER BY periods.period
  `);

  const all = result.rows.map((r) => ({
    period: r.period,
    invoices: Number(r.invoices),
    revenue: Number(r.revenue),
  }));
  const rows = all.slice(1).map((r, i) => ({
    period: r.period,
    label: periodLabel(r.period, input.groupBy),
    invoices: r.invoices,
    revenue: r.revenue,
    growth: growth(r.revenue, all[i]!.revenue),
  }));

  const length = end.getTime() - start.getTime();
  const [current, previous] = await Promise.all([
    revenueTotals(locationId, start, end),
    revenueTotals(locationId, new Date(start.getTime() - length), start),
  ]);

  return {
    rows,
    total: { ...current, growth: growth(current.revenue, previous.revenue) },
  };
}

const completedJobStatusSchema = z
  .enum(["all", "overnight", "readyForPickup", "outstandingBalance", "missing", "pickedUp"])
  .default("all");

const completedJobsInput = rangeSchema.extend({
  dateType: z.enum(["received", "pickup"]).default("received"),
  jobStatus: completedJobStatusSchema,
  paymentStatus: paymentStatusSchema,
  reversed: z.enum(["all", "yes", "no"]).default("all"),
});

function completedJobsWhere(
  input: z.infer<typeof completedJobsInput>,
  locationId: string | null | undefined,
) {
  const status = (() => {
    switch (input.jobStatus) {
      case "overnight":
        return and(eq(job.isOvernight, true), eq(job.isPickedUp, false));
      case "readyForPickup":
        return readyForPickupJob();
      case "outstandingBalance":
        return and(ne(invoice.status, "paid"), eq(job.isPickedUp, false));
      case "missing":
        return missingJob();
      case "pickedUp":
        return eq(job.isPickedUp, true);
      default:
        return undefined;
    }
  })();

  return and(
    isNull(job.deletedAt),
    // Finished work plus anything Inventory is tracking (overnight, missing, collected).
    or(
      eq(job.status, "completed"),
      eq(job.isPickedUp, true),
      eq(job.isOvernight, true),
      eq(job.isMissing, true),
    ),
    invoiceAtLocation(locationId),
    within(
      input.dateType === "pickup" ? jobPickup.pickedUpAt : job.createdAt,
      input.dateFrom,
      input.dateTo,
    ),
    status,
    input.paymentStatus === "all" ? undefined : eq(invoice.status, input.paymentStatus),
    input.reversed === "yes"
      ? isNotNull(job.reversedAt)
      : input.reversed === "no"
        ? isNull(job.reversedAt)
        : undefined,
  );
}

function completedJobsBase() {
  return db
    .select({
      id: job.id,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      customerName: customer.name,
      receivedAt: job.createdAt,
      description: invoiceItem.description,
      isPickedUp: job.isPickedUp,
      isMissing: job.isMissing,
      isOvernight: job.isOvernight,
      isReady: sql<boolean>`${inArray(
        job.id,
        db.select({ id: job.id }).from(job).where(readyForPickupJob()),
      )}`,
      pickedUpAt: jobPickup.pickedUpAt,
      total: invoice.total,
      paid: paidOnInvoice,
      paymentStatus: invoice.status,
      reversedAt: job.reversedAt,
      reversalReason: job.reversalReason,
      status: job.status,
    })
    .from(job)
    .innerJoin(invoice, and(eq(job.invoiceId, invoice.id), isNull(invoice.deletedAt)))
    .innerJoin(customer, eq(invoice.customerId, customer.id))
    .innerJoin(invoiceItem, eq(job.invoiceItemId, invoiceItem.id))
    .leftJoin(jobPickup, eq(jobPickup.invoiceId, invoice.id));
}

type CompletedJobRow = Awaited<ReturnType<ReturnType<typeof completedJobsBase>["execute"]>>[number];

const JOB_STATUS_LABEL = {
  pickedUp: "Picked Up",
  missing: "Missing",
  overnight: "Overnight",
  outstandingBalance: "Outstanding Balance",
  readyForPickup: "Ready for Pickup",
  completed: "Completed",
  inProgress: "In Progress",
} as const;

export type CompletedJobStatus = keyof typeof JOB_STATUS_LABEL;

// Same precedence as the Inventory badges; each key matches its Job Status filter.
function jobStatusKey(row: CompletedJobRow): CompletedJobStatus {
  if (row.isPickedUp) return "pickedUp";
  if (row.isMissing) return "missing";
  if (row.isOvernight) return "overnight";
  if (row.paymentStatus !== "paid") return "outstandingBalance";
  if (row.isReady) return "readyForPickup";
  return row.status === "completed" ? "completed" : "inProgress";
}

function toCompletedJob(row: CompletedJobRow) {
  return {
    id: row.id,
    invoiceId: row.invoiceId,
    invoiceNumber: row.invoiceNumber,
    customerName: row.customerName,
    receivedAt: row.receivedAt,
    description: row.description,
    status: jobStatusKey(row),
    pickedUpAt: row.pickedUpAt,
    total: row.total,
    balance: row.total - row.paid,
    paymentStatus: row.paymentStatus,
    reversedAt: row.reversedAt,
    reversalReason: row.reversalReason,
  };
}

async function listCompletedJobs(
  input: z.infer<typeof completedJobsInput>,
  locationId: string | null | undefined,
  page?: { page: number; pageSize: number },
) {
  const where = completedJobsWhere(input, locationId);
  const query = completedJobsBase()
    .where(where)
    .orderBy(
      desc(sql`coalesce(${jobPickup.pickedUpAt}, ${job.completedAt}, ${job.createdAt})`),
      desc(job.id),
    );
  const rows = page
    ? await query.limit(page.pageSize).offset((page.page - 1) * page.pageSize)
    : await query;
  return rows.map(toCompletedJob);
}

async function countCompletedJobs(
  input: z.infer<typeof completedJobsInput>,
  locationId: string | null | undefined,
) {
  const [row] = await db
    .select({ count: count() })
    .from(job)
    .innerJoin(invoice, and(eq(job.invoiceId, invoice.id), isNull(invoice.deletedAt)))
    .leftJoin(jobPickup, eq(jobPickup.invoiceId, invoice.id))
    .where(completedJobsWhere(input, locationId));
  return row?.count ?? 0;
}

const latestInvoicesInput = rangeSchema.extend({
  search: z.string().max(100).optional(),
  dateType: z.enum(["invoice", "paid"]).default("invoice"),
  paymentStatus: paymentStatusSchema,
});

const paidAt = sql<Date | null>`case when ${invoice.status} = 'paid' then ${lastPaymentAt} end`;

function latestInvoicesWhere(
  input: z.infer<typeof latestInvoicesInput>,
  locationId: string | null | undefined,
) {
  const search = searchPattern(input.search);
  return and(
    sentToCashierInvoice(),
    invoiceAtLocation(locationId),
    input.dateType === "paid"
      ? and(eq(invoice.status, "paid"), withinSql(lastPaymentAt, input.dateFrom, input.dateTo))
      : within(invoice.createdAt, input.dateFrom, input.dateTo),
    input.paymentStatus === "all" ? undefined : eq(invoice.status, input.paymentStatus),
    search
      ? or(
          ilike(customer.name, search.pattern),
          search.invoiceNumber
            ? eq(invoice.invoiceNumber, Number(search.invoiceNumber))
            : undefined,
        )
      : undefined,
  );
}

function latestInvoicesQuery(where: SQL | undefined) {
  return db
    .select({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      total: invoice.total,
      paid: paidOnInvoice,
      status: invoice.status,
      createdAt: invoice.createdAt,
      paidAt: paidAt.mapWith(payment.createdAt),
      customerName: customer.name,
      customerEmail: customer.email,
    })
    .from(invoice)
    .innerJoin(customer, eq(invoice.customerId, customer.id))
    .where(where)
    .orderBy(desc(invoice.createdAt), desc(invoice.invoiceNumber));
}

const formatInvoiceNumber = (n: number) => `INV-${String(n).padStart(4, "0")}`;

const fileStamp = () => new Date().toISOString().slice(0, 10);

type RevenueRow = Awaited<ReturnType<typeof revenueReport>>["rows"][number];
const revenueColumns: ExcelColumn<RevenueRow>[] = [
  { header: "Period", value: (r) => r.label, width: 20 },
  { header: "Invoices", value: (r) => r.invoices, format: "integer" },
  { header: "Revenue", value: (r) => centsToDollars(r.revenue), format: "currency", width: 16 },
  { header: "Growth", value: (r) => r.growth, format: "percent" },
];

type CompletedJob = ReturnType<typeof toCompletedJob>;
const completedJobColumns: ExcelColumn<CompletedJob>[] = [
  { header: "Job ID", value: (r) => formatInvoiceNumber(r.invoiceNumber) },
  { header: "Customer", value: (r) => r.customerName, width: 24 },
  { header: "Date Received", value: (r) => formatBusinessDate(r.receivedAt), width: 16 },
  { header: "Job Description", value: (r) => r.description ?? "", width: 50 },
  { header: "Status", value: (r) => JOB_STATUS_LABEL[r.status], width: 20 },
  { header: "Pickup Date", value: (r) => formatBusinessDate(r.pickedUpAt, ""), width: 16 },
  { header: "Total", value: (r) => centsToDollars(r.total), format: "currency", width: 14 },
  { header: "Balance", value: (r) => centsToDollars(r.balance), format: "currency", width: 14 },
  {
    header: "Reversal",
    value: (r) =>
      r.reversedAt ? `Reversed${r.reversalReason ? `: ${r.reversalReason}` : ""}` : "",
    width: 30,
  },
];

type LatestInvoice = Awaited<ReturnType<ReturnType<typeof latestInvoicesQuery>["execute"]>>[number];
const latestInvoiceColumns: ExcelColumn<LatestInvoice>[] = [
  { header: "Invoice", value: (r) => formatInvoiceNumber(r.invoiceNumber) },
  { header: "Customer", value: (r) => r.customerName, width: 24 },
  { header: "Invoice Date", value: (r) => formatBusinessDate(r.createdAt), width: 16 },
  { header: "Total", value: (r) => centsToDollars(r.total), format: "currency", width: 14 },
  { header: "Paid", value: (r) => centsToDollars(r.paid), format: "currency", width: 14 },
  {
    header: "Balance",
    value: (r) => centsToDollars(r.total - r.paid),
    format: "currency",
    width: 14,
  },
  { header: "Status", value: (r) => PAYMENT_STATUS_LABEL[r.status], width: 16 },
  { header: "Paid Date", value: (r) => formatBusinessDate(r.paidAt, ""), width: 16 },
];

export const dashboardReportsRouter = {
  revenueReport: protectedProcedure.input(revenueInput).handler(async ({ input, context }) => {
    return revenueReport(input, context.locationId);
  }),

  revenueReportExport: adminProcedure.input(revenueInput).handler(async ({ input, context }) => {
    const report = await revenueReport(input, context.locationId);
    return buildExcel(
      `revenue-report-${fileStamp()}.xlsx`,
      "Revenue",
      revenueColumns,
      report.rows,
      ["Total", report.total.invoices, centsToDollars(report.total.revenue), report.total.growth],
    );
  }),

  completedJobs: protectedProcedure
    .input(completedJobsInput.merge(pageSchema))
    .handler(async ({ input, context }) => {
      const [rows, total] = await Promise.all([
        listCompletedJobs(input, context.locationId, input),
        countCompletedJobs(input, context.locationId),
      ]);
      return { rows, total };
    }),

  completedJobsExport: adminProcedure
    .input(completedJobsInput)
    .handler(async ({ input, context }) => {
      const rows = await listCompletedJobs(input, context.locationId);
      return buildExcel(
        `completed-jobs-${fileStamp()}.xlsx`,
        "Completed Jobs",
        completedJobColumns,
        rows,
      );
    }),

  latestInvoices: protectedProcedure
    .input(latestInvoicesInput.merge(pageSchema))
    .handler(async ({ input, context }) => {
      const where = latestInvoicesWhere(input, context.locationId);
      const [rows, [totalRow]] = await Promise.all([
        latestInvoicesQuery(where)
          .limit(input.pageSize)
          .offset((input.page - 1) * input.pageSize),
        db
          .select({ count: count() })
          .from(invoice)
          .innerJoin(customer, eq(invoice.customerId, customer.id))
          .where(where),
      ]);
      return { rows, total: totalRow?.count ?? 0 };
    }),

  latestInvoicesExport: adminProcedure
    .input(latestInvoicesInput)
    .handler(async ({ input, context }) => {
      const rows = await latestInvoicesQuery(latestInvoicesWhere(input, context.locationId));
      return buildExcel(`invoices-${fileStamp()}.xlsx`, "Invoices", latestInvoiceColumns, rows);
    }),
};
