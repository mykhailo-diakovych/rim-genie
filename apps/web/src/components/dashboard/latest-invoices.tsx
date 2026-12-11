import { useState } from "react";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Mail, Search } from "lucide-react";
import { toast } from "sonner";

import { formatBusinessDateTime } from "@rim-genie/db/format-date";
import type { UserRole } from "@rim-genie/db/schema";

import { ExportButton } from "@/components/dashboard/export-button";
import { FilterSelect } from "@/components/dashboard/filter-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { authClient } from "@/lib/auth-client";
import { formatCents } from "@/lib/format-currency";
import { hasRouteAccess } from "@/lib/route-permissions";
import { useDebounce } from "@/lib/use-debounce";
import { orpc } from "@/utils/orpc";

type InvoiceStatus = "unpaid" | "partially_paid" | "paid";

const STATUS_STYLE: Record<InvoiceStatus, string> = {
  unpaid: "text-red-500",
  partially_paid: "text-yellow-500",
  paid: "text-green-600",
};

const STATUS_LABEL: Record<InvoiceStatus, string> = {
  unpaid: "Unpaid",
  partially_paid: "Partially Paid",
  paid: "Paid",
};

const DATE_TYPES = { invoice: "Invoice Date", paid: "Paid Date" } as const;
type DateType = keyof typeof DATE_TYPES;

export const PAYMENT_STATUSES = {
  all: "All payments",
  paid: "Paid",
  partially_paid: "Partially Paid",
  unpaid: "Unpaid",
} as const;
export type PaymentStatusFilter = keyof typeof PAYMENT_STATUSES;

export function LatestInvoices({ dateFrom, dateTo }: { dateFrom?: string; dateTo?: string }) {
  const { data: session } = authClient.useSession();
  const canOpenCashier = hasRouteAccess("/cashier", session?.user.role as UserRole | undefined);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim());
  const [dateType, setDateType] = useState<DateType>("invoice");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const rangeKey = `${dateFrom ?? ""}|${dateTo ?? ""}`;
  const [lastRangeKey, setLastRangeKey] = useState(rangeKey);
  if (rangeKey !== lastRangeKey) {
    setLastRangeKey(rangeKey);
    setPage(1);
  }

  const filters = {
    dateFrom,
    dateTo,
    dateType,
    paymentStatus,
    search: debouncedSearch || undefined,
  };
  const query = useQuery(
    orpc.dashboard.latestInvoices.queryOptions({
      input: { ...filters, page, pageSize },
      placeholderData: keepPreviousData,
    }),
  );
  const exportInvoices = useMutation(orpc.dashboard.latestInvoicesExport.mutationOptions());
  const sendReceipt = useMutation({
    ...orpc.cashier.invoices.sendReceipt.mutationOptions(),
    onSuccess: () => toast.success("Receipt sent successfully"),
    onError: (err: Error) => toast.error(`Failed to send: ${err.message}`),
  });

  const invoices = query.data?.rows ?? [];
  const total = query.data?.total ?? 0;
  const resetPage =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setPage(1);
    };

  return (
    <div className="flex flex-col gap-3 overflow-hidden rounded-xl border border-card-line bg-white p-3 shadow-card">
      <div className="flex items-center justify-between">
        <p className="font-rubik text-sm leading-4.5 font-medium text-body">Latest Invoices</p>
        <div className="flex items-center gap-2">
          <ExportButton
            isPending={exportInvoices.isPending}
            disabled={total === 0}
            onExport={() => exportInvoices.mutateAsync(filters)}
          />
          {canOpenCashier && (
            <Button
              nativeButton={false}
              variant="ghost"
              render={<Link to="/cashier" />}
              className="flex items-center gap-0.5 text-xs text-label"
            >
              View all
              <ChevronRight />
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-64">
          <Input
            value={search}
            placeholder="Search customer or invoice #..."
            leadingIcon={<Search className="size-4" />}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <FilterSelect
          label="Date type"
          value={dateType}
          options={DATE_TYPES}
          onChange={resetPage(setDateType)}
          className="w-36"
        />
        <FilterSelect
          label="Payment status"
          value={paymentStatus}
          options={PAYMENT_STATUSES}
          onChange={resetPage(setPaymentStatus)}
          className="w-40"
        />
      </div>

      {query.isLoading ? (
        <div className="h-24 animate-pulse rounded-md bg-page" />
      ) : invoices.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-4">
          <p className="font-rubik text-xs text-label">No invoices match these filters</p>
          {page > 1 && (
            <Button variant="outline" onClick={() => setPage(1)}>
              Back to first page
            </Button>
          )}
        </div>
      ) : (
        <div className="flex w-full flex-col">
          <div className="flex w-full">
            <div className="flex h-8 min-w-0 flex-1 items-center border-t border-l border-field-line px-2 py-1.5">
              <span className="font-rubik text-xs leading-3.5 font-normal text-label">Invoice</span>
            </div>
            <div className="flex h-8 min-w-0 flex-1 items-center border-t border-l border-field-line px-2 py-1.5">
              <span className="font-rubik text-xs leading-3.5 font-normal text-label">
                Customer
              </span>
            </div>
            <div className="flex h-8 w-20 items-center border-t border-l border-field-line px-2 py-1.5">
              <span className="font-rubik text-xs leading-3.5 font-normal text-label">Total</span>
            </div>
            <div className="flex h-8 w-24 items-center border-t border-l border-field-line px-2 py-1.5">
              <span className="font-rubik text-xs leading-3.5 font-normal text-label">Status</span>
            </div>
            <div className="flex h-8 w-40 items-center border-t border-l border-field-line px-2 py-1.5">
              <span className="font-rubik text-xs leading-3.5 font-normal text-label">
                Paid Date
              </span>
            </div>
            <div className="flex h-8 w-12 items-center justify-center border-t border-r border-l border-field-line px-2 py-1.5">
              <span className="font-rubik text-xs leading-3.5 font-normal text-label">Send</span>
            </div>
          </div>

          {invoices.map((inv, idx) => {
            const isLast = idx === invoices.length - 1;
            const borderBottom = isLast ? "border-b" : "";
            return (
              <div key={inv.id} className="flex w-full">
                <div
                  className={`border-t border-l ${borderBottom} flex h-8 min-w-0 flex-1 items-center border-field-line px-2`}
                >
                  {canOpenCashier ? (
                    <Link
                      to="/cashier/$invoiceId"
                      params={{ invoiceId: inv.id }}
                      className="font-rubik text-xs leading-3.5 text-blue hover:underline"
                    >
                      INV-{String(inv.invoiceNumber).padStart(4, "0")}
                    </Link>
                  ) : (
                    <span className="font-rubik text-xs leading-3.5 text-body">
                      INV-{String(inv.invoiceNumber).padStart(4, "0")}
                    </span>
                  )}
                </div>
                <div
                  className={`border-t border-l ${borderBottom} flex h-8 min-w-0 flex-1 items-center border-field-line px-2`}
                >
                  <span className="min-w-0 flex-1 truncate font-rubik text-xs leading-3.5 text-body">
                    {inv.customerName}
                  </span>
                </div>
                <div
                  className={`border-t border-l ${borderBottom} flex h-8 w-20 items-center border-field-line px-2`}
                >
                  <span className="font-rubik text-xs leading-3.5 text-body">
                    {formatCents(inv.total)}
                  </span>
                </div>
                <div
                  className={`border-t border-l ${borderBottom} flex h-8 w-24 items-center border-field-line px-2`}
                >
                  <span className={`font-rubik text-xs leading-3.5 ${STATUS_STYLE[inv.status]}`}>
                    {STATUS_LABEL[inv.status]}
                  </span>
                </div>
                <div
                  className={`border-t border-l ${borderBottom} flex h-8 w-40 items-center border-field-line px-2`}
                >
                  <span className="font-rubik text-xs leading-3.5 text-body">
                    {formatBusinessDateTime(inv.paidAt)}
                  </span>
                </div>
                <div
                  className={`border-t border-r border-l ${borderBottom} flex h-8 w-12 items-center justify-center border-field-line px-2`}
                >
                  {canOpenCashier && (
                    <button
                      type="button"
                      disabled={sendReceipt.isPending}
                      onClick={() => sendReceipt.mutate({ invoiceId: inv.id })}
                      className="flex items-center justify-center rounded p-1 text-label transition-colors hover:bg-page hover:text-body disabled:opacity-50"
                      title="Send invoice"
                    >
                      <Mail className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={resetPage(setPageSize)}
          />
        </div>
      )}
    </div>
  );
}
