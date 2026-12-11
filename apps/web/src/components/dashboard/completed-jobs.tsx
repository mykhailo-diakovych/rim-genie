import { useState } from "react";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { formatBusinessDate } from "@rim-genie/db/format-date";
import type { UserRole } from "@rim-genie/db/schema";

import { PAYMENT_STATUSES, type PaymentStatusFilter } from "@/components/dashboard/latest-invoices";
import { ExportButton } from "@/components/dashboard/export-button";
import { FilterSelect, tableCell, tableHeadCell } from "@/components/dashboard/filter-select";
import {
  DateRangeFilter,
  getDateFrom,
  getDateTo,
  parseDateRange,
  type DateRange,
} from "@/components/ui/date-range-filter";
import { Pagination } from "@/components/ui/pagination";
import { authClient } from "@/lib/auth-client";
import { formatCents } from "@/lib/format-currency";
import { hasRouteAccess } from "@/lib/route-permissions";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { orpc } from "@/utils/orpc";

const DATE_TYPES = { received: "Date Received", pickup: "Pickup Date" } as const;
type DateType = keyof typeof DATE_TYPES;

const JOB_STATUSES = {
  all: "All statuses",
  overnight: "Overnight",
  readyForPickup: "Ready for Pickup",
  outstandingBalance: "Outstanding Balance",
  missing: "Missing",
  pickedUp: "Picked Up",
} as const;
type JobStatusFilter = keyof typeof JOB_STATUSES;

const REVERSED = { all: "Reversed: All", yes: "Reversed: Yes", no: "Reversed: No" } as const;
type ReversedFilter = keyof typeof REVERSED;

const STATUS_BADGE = {
  pickedUp: { label: "Picked Up", className: "bg-green/10 text-green" },
  missing: { label: "Missing", className: "bg-error-100 text-red" },
  overnight: { label: "Overnight", className: "bg-banner-navy text-banner-navy-foreground" },
  outstandingBalance: {
    label: "Outstanding Balance",
    className: "bg-badge-orange/10 text-badge-orange",
  },
  readyForPickup: { label: "Ready for Pickup", className: "bg-blue/10 text-blue" },
  completed: { label: "Completed", className: "bg-page text-label" },
  inProgress: { label: "In Progress", className: "bg-page text-label" },
} as const;

const th = cn(tableHeadCell, "text-left whitespace-nowrap");
const td = cn(tableCell, "align-top");

export function CompletedJobs() {
  const { data: session } = authClient.useSession();
  const canOpenCashier = hasRouteAccess("/cashier", session?.user.role as UserRole | undefined);
  const [dateRange, setDateRangeState] = usePersistedState<DateRange>(
    "dashboard.completedJobs.dateRange",
    "30d",
    (v) => parseDateRange(v, "30d"),
  );
  const [dateType, setDateType] = useState<DateType>("received");
  const [jobStatus, setJobStatus] = useState<JobStatusFilter>("all");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusFilter>("all");
  const [reversed, setReversed] = useState<ReversedFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const resetPage =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setPage(1);
    };

  const filters = {
    dateFrom: getDateFrom(dateRange),
    dateTo: getDateTo(dateRange),
    dateType,
    jobStatus,
    paymentStatus,
    reversed,
  };
  const query = useQuery(
    orpc.dashboard.completedJobs.queryOptions({
      input: { ...filters, page, pageSize },
      placeholderData: keepPreviousData,
    }),
  );
  const exportJobs = useMutation(orpc.dashboard.completedJobsExport.mutationOptions());

  const rows = query.data?.rows ?? [];
  const total = query.data?.total ?? 0;

  return (
    <div className="flex flex-col gap-3 overflow-hidden rounded-xl border border-card-line bg-white p-3 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <p className="font-rubik text-sm leading-4.5 font-medium text-body">Completed Jobs</p>
        <ExportButton
          isPending={exportJobs.isPending}
          disabled={total === 0}
          onExport={() => exportJobs.mutateAsync(filters)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <DateRangeFilter
          value={dateRange}
          onChange={resetPage(setDateRangeState)}
          aria-label="Date range"
        />
        <FilterSelect
          label="Date type"
          value={dateType}
          options={DATE_TYPES}
          onChange={resetPage(setDateType)}
          className="w-36"
        />
        <FilterSelect
          label="Job status"
          value={jobStatus}
          options={JOB_STATUSES}
          onChange={resetPage(setJobStatus)}
          className="w-44"
        />
        <FilterSelect
          label="Payment status"
          value={paymentStatus}
          options={PAYMENT_STATUSES}
          onChange={resetPage(setPaymentStatus)}
          className="w-40"
        />
        <FilterSelect
          label="Reversed"
          value={reversed}
          options={REVERSED}
          onChange={resetPage(setReversed)}
          className="w-36"
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-240 border-collapse font-rubik text-xs text-body">
          <thead>
            <tr className="border-y border-field-line text-label">
              <th className={th}>Job ID</th>
              <th className={th}>Customer</th>
              <th className={th}>Date Received</th>
              <th className={th}>Job Description</th>
              <th className={th}>Status</th>
              <th className={th}>Pickup Date</th>
              <th className={cn(th, "text-right")}>Total</th>
              <th className={cn(th, "text-right")}>Balance</th>
              <th className={th}>Reversal</th>
            </tr>
          </thead>
          <tbody>
            {query.isLoading ? (
              <tr>
                <td colSpan={9} className="border-x border-b border-field-line p-2">
                  <div className="h-24 animate-pulse rounded-md bg-page" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td
                  colSpan={9}
                  className="border-x border-b border-field-line py-6 text-center text-label"
                >
                  No completed jobs match these filters
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const jobId = `INV-${String(row.invoiceNumber).padStart(4, "0")}`;
                return (
                  <tr key={row.id} className="border-b border-field-line">
                    <td className={cn(td, "whitespace-nowrap")}>
                      {canOpenCashier ? (
                        <Link
                          to="/cashier/$invoiceId"
                          params={{ invoiceId: row.invoiceId }}
                          className="text-blue hover:underline"
                        >
                          {jobId}
                        </Link>
                      ) : (
                        jobId
                      )}
                    </td>
                    <td className={td}>{row.customerName}</td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      {formatBusinessDate(row.receivedAt)}
                    </td>
                    <td className={cn(td, "max-w-80")}>{row.description ?? "—"}</td>
                    <td className={td}>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 whitespace-nowrap",
                          STATUS_BADGE[row.status].className,
                        )}
                      >
                        {STATUS_BADGE[row.status].label}
                      </span>
                    </td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      {formatBusinessDate(row.pickedUpAt)}
                    </td>
                    <td className={cn(td, "text-right tabular-nums")}>{formatCents(row.total)}</td>
                    <td
                      className={cn(
                        td,
                        "text-right tabular-nums",
                        row.balance > 0 ? "text-red" : undefined,
                      )}
                    >
                      {formatCents(row.balance)}
                    </td>
                    <td className={td}>
                      {row.reversedAt ? (
                        <span className="flex flex-col gap-0.5">
                          <span className="text-badge-orange">
                            Reversed {formatBusinessDate(row.reversedAt)}
                          </span>
                          {row.reversalReason && (
                            <span className="text-label">{row.reversalReason}</span>
                          )}
                        </span>
                      ) : (
                        <span className="text-label" aria-label="Not reversed">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={resetPage(setPageSize)}
        />
      )}
    </div>
  );
}
