import { useState } from "react";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";

import { ExportButton } from "@/components/dashboard/export-button";
import { FilterSelect, tableCell, tableHeadCell } from "@/components/dashboard/filter-select";
import {
  DATE_RANGES,
  DateRangeFilter,
  getCalendarBounds,
  type DateRange,
} from "@/components/ui/date-range-filter";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatCents } from "@/lib/format-currency";
import { cn } from "@/lib/utils";
import { orpc } from "@/utils/orpc";

const GROUP_BY_LABELS = {
  day: "Daily",
  month: "Monthly",
  year: "Yearly",
} as const;
type GroupBy = keyof typeof GROUP_BY_LABELS;

function Growth({ value }: { value: number | null }) {
  if (value === null) return <span className="text-label">—</span>;
  return (
    <span className={value >= 0 ? "text-green" : "text-red"}>
      {value > 0 ? "+" : ""}
      {value}%
    </span>
  );
}

const cellClass = cn(tableCell, "text-right tabular-nums");
const headClass = cn(tableHeadCell, "text-right");

export function RevenueReportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [dateRange, setDateRange] = useState<DateRange>("thisYear");
  const [groupBy, setGroupBy] = useState<GroupBy>("month");

  const input = { ...getCalendarBounds(dateRange), groupBy };
  const report = useQuery({
    ...orpc.dashboard.revenueReport.queryOptions({ input, placeholderData: keepPreviousData }),
    enabled: open,
  });
  const exportReport = useMutation(orpc.dashboard.revenueReportExport.mutationOptions());

  const rows = report.data?.rows ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <div className="flex max-h-[85svh] flex-col gap-4 overflow-y-auto px-4 pt-4 pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2 pr-6">
            <div className="flex flex-col gap-1">
              <DialogTitle className="text-lg">Revenue Report</DialogTitle>
              <DialogDescription>
                Payments received in each period, compared with the period before it.
              </DialogDescription>
            </div>
            <ExportButton
              isPending={exportReport.isPending}
              disabled={!report.data || report.data.total.revenue === 0}
              onExport={() => exportReport.mutateAsync(input)}
            />
          </div>

          <div className="flex flex-wrap items-start gap-3">
            <div className="flex flex-col gap-1">
              <span className="font-rubik text-xs text-label">Date Range</span>
              <DateRangeFilter
                value={dateRange}
                onChange={setDateRange}
                presets={DATE_RANGES}
                aria-label="Date range"
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-rubik text-xs text-label">Group By</span>
              <FilterSelect
                label="Group by"
                value={groupBy}
                options={GROUP_BY_LABELS}
                onChange={setGroupBy}
                className="w-40"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-120 border-collapse font-rubik text-xs text-body">
              <thead>
                <tr className="border-y border-field-line text-label">
                  <th className={cn(tableHeadCell, "text-left")}>Period</th>
                  <th className={headClass}>Invoices</th>
                  <th className={headClass}>Revenue</th>
                  <th className={headClass}>Growth</th>
                </tr>
              </thead>
              <tbody>
                {report.isLoading ? (
                  <tr>
                    <td colSpan={4} className="border-x border-b border-field-line p-2">
                      <div className="h-24 animate-pulse rounded-md bg-page" />
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.period} className="border-b border-field-line">
                      <td className={tableCell}>{row.label}</td>
                      <td className={cellClass}>{row.invoices}</td>
                      <td className={cellClass}>{formatCents(row.revenue)}</td>
                      <td className={cellClass}>
                        <Growth value={row.growth} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {report.data && rows.length > 0 && (
                <tfoot>
                  <tr className="border-b border-field-line font-medium">
                    <td className={tableCell}>Total</td>
                    <td className={cellClass}>{report.data.total.invoices}</td>
                    <td className={cellClass}>{formatCents(report.data.total.revenue)}</td>
                    <td className={cellClass}>
                      <Growth value={report.data.total.growth} />
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="font-rubik text-xs text-label">
            Growth compares each period with the one before it. The total compares the whole range
            with the same length of time just before it.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
