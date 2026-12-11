import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Building2,
  ChevronLeft,
  CircleDollarSign,
  FilePenLine,
  Info,
  MapPin,
  Phone,
  Printer,
  Send,
  Trash2,
  User,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { formatBusinessDate, formatBusinessDateTime } from "@rim-genie/db/format-date";
import { lineQuantityLabel, lineTotalCents } from "@rim-genie/db/line-item";
import { SENT_TO_CASHIER_STATUS } from "@rim-genie/db/quote-status";

import { ModificationHistory } from "@/components/cashier/modification-history";
import { RequestModificationDialog } from "@/components/cashier/request-modification-dialog";
import { Button } from "@/components/ui/button";
import {
  RowActionsMenu,
  RowActionsMenuItem,
  RowActionsMenuSeparator,
} from "@/components/ui/row-actions-menu";
import { StickyActionBar } from "@/components/layout/sticky-action-bar";
import { formatCents } from "@/lib/format-currency";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { validateInvoiceOrigin } from "@/lib/invoice-origin";
import { orpc } from "@/utils/orpc";

export const Route = createFileRoute("/_app/cashier/$invoiceId/")({
  validateSearch: validateInvoiceOrigin,
  head: () => ({
    meta: [{ title: "Rim-Genie | Invoice" }],
  }),
  component: InvoiceDetailPage,
});

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-page ${className}`} />;
}

function formatPaymentMode(mode: string) {
  const map: Record<string, string> = {
    cash: "Cash",
    credit_card: "Credit Card",
    debit_card: "Debit Card",
    bank_transfer: "Bank Transfer",
    cheque: "Cheque",
  };
  return map[mode] ?? mode;
}

function MoreDropdown({
  invoiceId,
  customerEmail,
  customerPhone,
  onPrint,
  onDelete,
  isDeleting,
}: {
  invoiceId: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  onPrint: () => void;
  onDelete?: () => void;
  isDeleting: boolean;
}) {
  const sendReceipt = useMutation({
    ...orpc.cashier.invoices.sendReceipt.mutationOptions(),
    onSuccess: () => toast.success("Receipt sent successfully"),
    onError: (err: Error) => toast.error(`Failed to send: ${err.message}`),
  });

  return (
    <RowActionsMenu label="More actions" className="size-9.5">
      <RowActionsMenuItem onClick={onPrint}>
        <Printer className="text-blue" />
        Print
      </RowActionsMenuItem>
      <RowActionsMenuItem
        disabled={(!customerEmail && !customerPhone) || sendReceipt.isPending}
        onClick={() => sendReceipt.mutate({ invoiceId })}
      >
        <Send className="text-blue" />
        Send (Email/SMS)
      </RowActionsMenuItem>
      {onDelete && (
        <>
          <RowActionsMenuSeparator />
          <RowActionsMenuItem destructive disabled={isDeleting} onClick={onDelete}>
            <Trash2 />
            Delete
          </RowActionsMenuItem>
        </>
      )}
    </RowActionsMenu>
  );
}

function InvoiceDetailPage() {
  const { invoiceId } = Route.useParams();
  const { from } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showRequestModification, setShowRequestModification] = useState(false);
  const [showRequestApproval, setShowRequestApproval] = useState(false);
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const isAdmin = session?.user?.role === "admin";

  const invoiceQuery = useQuery(
    orpc.cashier.invoices.get.queryOptions({ input: { id: invoiceId } }),
  );
  const inv = invoiceQuery.data;

  const totalPaid = inv?.payments?.reduce((sum, p) => sum + p.amount, 0) ?? 0;
  const balance = (inv?.total ?? 0) - totalPaid;

  const invalidateInvoice = async () => {
    await queryClient.invalidateQueries({
      queryKey: orpc.cashier.invoices.get.key({ input: { id: invoiceId } }),
    });
    await queryClient.invalidateQueries({
      queryKey: orpc.cashier.invoices.list.key(),
    });
  };

  const deleteInvoice = useMutation({
    ...orpc.cashier.invoices.delete.mutationOptions(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: orpc.cashier.invoices.list.key(),
      });
      toast.success("Invoice deleted");
      setShowDeleteConfirm(false);
      navigate({ to: "/cashier", search: { tab: "unpaid", dateRange: "30d" } });
    },
    onError: (err: Error) => toast.error(`Failed to delete: ${err.message}`),
  });

  const sendToTechnician = useMutation({
    ...orpc.cashier.jobs.sendToTechnician.mutationOptions(),
    onSuccess: async () => {
      await invalidateInvoice();
      toast.success("Jobs sent to technician");
    },
    onError: (err: Error) => toast.error(`Failed to send: ${err.message}`),
  });

  const { data: pendingModification } = useQuery(
    orpc.invoiceModification.pendingForInvoice.queryOptions({ input: { invoiceId } }),
  );
  const { data: pendingTechnicianApproval } = useQuery(
    orpc.invoiceModification.pendingForInvoice.queryOptions({
      input: { invoiceId, type: "send_to_technician" },
    }),
  );
  const inCashierQueue = inv?.quote?.status === SENT_TO_CASHIER_STATUS;

  const hasBalance = balance > 0;
  const hasPaymentReference = inv?.payments?.some((p) => p.reference) ?? false;
  const hasJobs = (inv?.jobs?.length ?? 0) > 0;
  const needsTechnicianApproval = hasBalance && !hasJobs && !isAdmin;

  const jobStatusCounts = inv?.jobs?.reduce(
    (acc, j) => {
      acc[j.status] = (acc[j.status] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  return (
    <div className="flex flex-1 flex-col gap-5 p-3 sm:p-5">
      <StickyActionBar className="print:hidden">
        {from === "customer" && inv?.customer ? (
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link to="/customers/$customerId" params={{ customerId: inv.customer.id }} />}
          >
            <ChevronLeft />
            Back to customer
          </Button>
        ) : (
          <Button variant="outline" nativeButton={false} render={<Link to="/cashier" />}>
            <ChevronLeft />
            Back to list
          </Button>
        )}

        <div className="flex flex-1 items-center justify-end gap-2">
          {inCashierQueue && (
            <Button
              variant="outline"
              onClick={() => setShowRequestModification(true)}
              disabled={!!pendingModification}
            >
              <FilePenLine />
              Request Modification
            </Button>
          )}
          {inv && hasBalance && (
            <Button
              color="success"
              disabled={!inCashierQueue}
              nativeButton={false}
              render={
                <Link to="/cashier/$invoiceId/checkout" params={{ invoiceId }} search={{ from }} />
              }
            >
              <CircleDollarSign />
              Pay
            </Button>
          )}
          {needsTechnicianApproval ? (
            <Button
              variant="outline"
              onClick={() => setShowRequestApproval(true)}
              disabled={!inv || !inCashierQueue || !!pendingTechnicianApproval}
            >
              <Send />
              Request Admin Approval
            </Button>
          ) : (
            <Button
              variant="outline"
              onClick={() => sendToTechnician.mutate({ invoiceId })}
              disabled={!inv || sessionPending || sendToTechnician.isPending || hasJobs}
            >
              <Send />
              {hasJobs ? "Sent to Technician" : "To Technician"}
            </Button>
          )}
          <MoreDropdown
            invoiceId={invoiceId}
            customerEmail={inv?.customer?.email}
            customerPhone={inv?.customer?.phone}
            onPrint={() => window.open(`/api/invoices/${invoiceId}/pdf`, "_blank")}
            onDelete={isAdmin ? () => setShowDeleteConfirm(true) : undefined}
            isDeleting={deleteInvoice.isPending}
          />
        </div>
      </StickyActionBar>

      {pendingModification && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-amber-100 px-3 py-2 font-rubik text-xs text-amber-700 print:hidden">
          <span className="font-medium">Modification request pending</span>
          <span>
            Awaiting {pendingModification.assignedAdmin?.name ?? "admin"} · requested by{" "}
            {pendingModification.requestedBy?.name ?? "cashier"} on{" "}
            {formatBusinessDate(pendingModification.createdAt)}
          </span>
        </div>
      )}

      {pendingTechnicianApproval && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-amber-100 px-3 py-2 font-rubik text-xs text-amber-700 print:hidden">
          <span className="font-medium">Admin approval pending</span>
          <span>
            Awaiting {pendingTechnicianApproval.assignedAdmin?.name ?? "admin"} · requested by{" "}
            {pendingTechnicianApproval.requestedBy?.name ?? "cashier"} on{" "}
            {formatBusinessDate(pendingTechnicianApproval.createdAt)}
          </span>
        </div>
      )}

      {hasJobs && jobStatusCounts && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-page px-3 py-2 font-rubik text-xs text-body print:hidden">
          <span className="font-medium">Jobs:</span>
          {jobStatusCounts.pending && (
            <span className="text-label">{jobStatusCounts.pending} pending</span>
          )}
          {jobStatusCounts.accepted && (
            <span className="text-label">{jobStatusCounts.accepted} accepted</span>
          )}
          {jobStatusCounts.in_progress && (
            <span className="text-blue">{jobStatusCounts.in_progress} in progress</span>
          )}
          {jobStatusCounts.completed && (
            <span className="text-green">{jobStatusCounts.completed} completed</span>
          )}
        </div>
      )}

      <div className="flex flex-1 flex-col gap-3 overflow-hidden rounded-xl border border-card-line bg-white p-3 shadow-card print:border-0 print:shadow-none">
        <div className="flex items-center justify-between">
          <img src="/logo.png" alt="Rim Genie" className="h-20 w-auto" />
          <h2 className="font-rubik text-[22px] leading-6.5 font-medium text-body">
            {invoiceQuery.isLoading ? <Skeleton className="h-6 w-32" /> : "Invoice"}
          </h2>
        </div>

        <div className="h-px bg-field-line" />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex gap-4">
            <div className="flex flex-col gap-2 pr-4 font-rubik">
              <span className="text-xs text-label">Invoice #:</span>
              <span className="text-sm text-body">
                {invoiceQuery.isLoading ? <Skeleton className="h-4 w-16" /> : inv?.invoiceNumber}
              </span>
            </div>

            <div className="w-px self-stretch bg-field-line" />

            <div className="flex flex-col gap-2 px-4 font-rubik">
              <span className="text-xs text-label">Date:</span>
              <span className="text-sm text-body">
                {invoiceQuery.isLoading ? (
                  <Skeleton className="h-4 w-24" />
                ) : (
                  formatBusinessDate(inv?.createdAt)
                )}
              </span>
            </div>
          </div>

          <div className="hidden w-px self-stretch bg-field-line sm:block" />

          <div className="flex flex-1 items-center justify-end gap-3 font-rubik">
            <span className="shrink-0 text-xs text-label">Invoice to:</span>
            {inv?.customer && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1.5">
                  <User className="size-4 shrink-0 text-ghost" />
                  <span className="text-sm font-medium text-body">{inv.customer.name}</span>
                </div>
                {inv.customer.phone && (
                  <div className="flex items-center gap-1.5">
                    <Phone className="size-4 shrink-0 text-ghost" />
                    <span className="text-sm text-body">{inv.customer.phone}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {inv?.quote?.customerReason && (
          <>
            <div className="h-px bg-field-line" />
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 font-rubik">
              <span className="text-xs text-label">Reason for visit:</span>
              <span className="text-sm whitespace-pre-wrap text-body">
                {inv.quote.customerReason}
              </span>
            </div>
          </>
        )}

        <div className="h-px bg-field-line" />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex flex-1 flex-col gap-2 font-rubik">
            <span className="text-base text-body">Total:</span>
            <span className="text-[22px] leading-6.5 font-medium text-body">
              {invoiceQuery.isLoading ? (
                <Skeleton className="h-6 w-32" />
              ) : (
                formatCents(inv?.total ?? 0)
              )}
            </span>
          </div>

          <div className="hidden w-px self-stretch bg-field-line sm:block" />

          <div className="flex items-center justify-end">
            <div className="flex flex-col gap-1 font-rubik text-sm text-body">
              <span className="font-semibold">Rim Genie</span>
              <div className="flex items-center gap-1.5">
                <Building2 className="size-4 shrink-0 text-ghost" />
                <span>82c Waltham Park Rd,</span>
              </div>
              <div className="flex items-center gap-1.5">
                <MapPin className="size-4 shrink-0 text-ghost" />
                <span>Kingston, Jamaica</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Phone className="size-4 shrink-0 text-ghost" />
                <span>876-830-9624</span>
              </div>
            </div>
          </div>
        </div>

        <div className="h-px bg-field-line" />

        <div className="flex-1 overflow-x-auto">
          <table className="w-full min-w-[500px] font-rubik text-xs">
            <thead>
              <tr className="border-t border-b border-field-line text-left text-label">
                <th className="w-18 border-l border-field-line px-2 py-2 font-normal">#</th>
                <th className="border-l border-field-line px-2 py-2 font-normal">Description</th>
                <th className="w-18 border-l border-field-line px-2 py-2 font-normal">Quantity</th>
                <th className="w-30 border-l border-field-line px-2 py-2 font-normal">Unit Cost</th>
                <th className="w-30 border-r border-l border-field-line px-2 py-2 font-normal">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {invoiceQuery.isLoading ? (
                <tr className="border-b border-field-line">
                  <td colSpan={5} className="border-r border-l border-field-line px-2 py-6">
                    <div className="flex items-center justify-center">
                      <div className="h-5 w-5 animate-spin rounded-full border-2 border-blue border-t-transparent" />
                    </div>
                  </td>
                </tr>
              ) : (
                (inv?.items ?? []).map((item, idx) => (
                  <tr key={item.id} className="border-b border-field-line align-top">
                    <td className="border-l border-field-line px-2 py-2 text-sm text-body">
                      {idx + 1}
                    </td>
                    <td className="border-l border-field-line px-2 py-2">
                      <div className="flex flex-col gap-1">
                        <span className="text-sm text-body">{item.description ?? "Rim Job"}</span>
                        {item.comments && (
                          <span className="text-xs text-label">Comments: {item.comments}</span>
                        )}
                      </div>
                    </td>
                    <td className="border-l border-field-line px-2 py-2 text-sm text-body">
                      {lineQuantityLabel(item)}
                    </td>
                    <td className="border-l border-field-line px-2 py-2 text-sm text-body">
                      {formatCents(item.unitCost)}
                    </td>
                    <td className="border-r border-l border-field-line px-2 py-2">
                      <span className="text-sm text-body">{formatCents(lineTotalCents(item))}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {inv?.notes && (
          <div className="font-rubik text-xs">
            <span className="text-label">Comments: </span>
            <span className="text-body">{inv.notes}</span>
          </div>
        )}

        {(inv?.quote?.items?.length ?? 0) > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5 font-rubik">
              <span className="text-sm text-body">Services Excluded:</span>
              <span className="text-xs text-label">
                The following services were offered as part of our assessment and were declined by
                the client
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[500px] font-rubik text-xs">
                <thead>
                  <tr className="border-t border-field-line text-left text-label">
                    <th className="w-18 border-l border-field-line px-2 py-1 font-normal">#</th>
                    <th className="border-l border-field-line px-2 py-1 font-normal">
                      Service name
                    </th>
                    <th className="w-30 border-r border-l border-field-line px-2 py-1 font-normal">
                      Cost
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {inv?.quote?.items?.map((item, idx) => (
                    <tr
                      key={item.id}
                      className={`border-t border-field-line ${idx === (inv.quote?.items?.length ?? 0) - 1 ? "border-b" : ""}`}
                    >
                      <td className="border-l border-field-line px-2 py-1.5 text-xs text-body">
                        {idx + 1}
                      </td>
                      <td className="border-l border-field-line px-2 py-1.5">
                        <div className="flex items-center gap-2">
                          <span className="shrink-0 rounded-full bg-ghost px-1.5 py-0.5 font-rubik text-[10px] leading-normal text-white">
                            NOT INCLUDED
                          </span>
                          <span className="text-xs text-body">
                            {item.description ?? item.itemType}
                          </span>
                        </div>
                      </td>
                      <td className="border-r border-l border-field-line px-2 py-1.5 text-xs text-body">
                        {formatCents(lineTotalCents(item))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="h-px bg-field-line" />

        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-3 px-3 font-rubik text-base">
            <span className="text-label">Subtotal:</span>
            <span className="text-body">{formatCents(inv?.subtotal ?? 0)}</span>
          </div>
          {(inv?.quote?.vipDiscountPercent ?? 0) > 0 && (
            <div className="flex items-center gap-3 px-3 font-rubik text-sm">
              <span className="text-label">VIP Discount ({inv!.quote!.vipDiscountPercent}%):</span>
              <span className="text-green">
                -
                {formatCents(
                  Math.round(((inv?.subtotal ?? 0) * inv!.quote!.vipDiscountPercent) / 100),
                )}
              </span>
            </div>
          )}
          {(inv?.quote?.rewardDiscountPercent ?? 0) > 0 && (
            <div className="flex items-center gap-3 px-3 font-rubik text-sm">
              <span className="text-label">
                Reward Discount ({inv!.quote!.rewardDiscountPercent}%):
              </span>
              <span className="text-green">
                -
                {formatCents(
                  Math.round(((inv?.subtotal ?? 0) * inv!.quote!.rewardDiscountPercent) / 100),
                )}
              </span>
            </div>
          )}
          {(inv?.discount ?? 0) > 0 && (
            <div className="flex items-center gap-3 px-3 font-rubik text-base">
              <span className="text-label">Discount:</span>
              <span className="text-body">-{formatCents(inv?.discount ?? 0)}</span>
            </div>
          )}
          {(inv?.tax ?? 0) > 0 && (
            <div className="flex items-center gap-3 px-3 font-rubik text-base">
              <span className="text-label">Tax:</span>
              <span className="text-body">+{formatCents(inv?.tax ?? 0)}</span>
            </div>
          )}
          <div className="flex items-center gap-3 bg-green px-3 py-2 font-rubik text-[22px] leading-6.5 text-white">
            <span>Total:</span>
            <span className="font-medium">{formatCents(inv?.total ?? 0)}</span>
          </div>
          {totalPaid > 0 && (
            <div className="flex items-center gap-3 px-3 font-rubik text-base">
              <span className="text-label">Paid:</span>
              <span className="text-body">{formatCents(totalPaid)}</span>
            </div>
          )}
          <div className="flex items-center gap-3 px-3 font-rubik text-base">
            <span className="text-label">Balance Due:</span>
            <span className="text-body">{formatCents(balance)}</span>
          </div>
        </div>
      </div>

      {(inv?.payments?.length ?? 0) > 0 && (
        <div className="overflow-hidden rounded-xl border border-card-line bg-white p-3 shadow-card print:border-0 print:shadow-none">
          <h3 className="mb-2 font-rubik text-base font-medium text-body">Payment History</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[500px] font-rubik text-xs">
              <thead>
                <tr className="border-t border-b border-field-line text-left text-label">
                  <th className="border-l border-field-line px-2 py-1.5 font-normal">Date</th>
                  <th className="border-l border-field-line px-2 py-1.5 font-normal">Method</th>
                  <th className="border-l border-field-line px-2 py-1.5 font-normal">Amount</th>
                  {hasPaymentReference && (
                    <th className="border-l border-field-line px-2 py-1.5 font-normal">
                      Reference
                    </th>
                  )}
                  <th className="border-r border-l border-field-line px-2 py-1.5 font-normal">
                    Received By
                  </th>
                </tr>
              </thead>
              <tbody>
                {inv?.payments?.map((p) => (
                  <tr key={p.id} className="border-b border-field-line">
                    <td className="border-l border-field-line px-2 py-2 text-sm text-body">
                      {formatBusinessDateTime(p.createdAt)}
                    </td>
                    <td className="border-l border-field-line px-2 py-2 text-sm text-body">
                      {formatPaymentMode(p.mode)}
                    </td>
                    <td className="border-l border-field-line px-2 py-2 text-sm text-body">
                      {formatCents(p.amount)}
                    </td>
                    {hasPaymentReference && (
                      <td className="border-l border-field-line px-2 py-2 text-sm text-body">
                        {p.reference}
                      </td>
                    )}
                    <td className="border-r border-l border-field-line px-2 py-2 text-sm text-body">
                      {p.receivedBy?.name ?? "\u2014"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ModificationHistory invoiceId={invoiceId} />

      <div className="flex items-center gap-3 rounded-md bg-[#ebf5ff] px-3 py-3 print:border print:border-field-line print:bg-transparent">
        <div className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#cbe5fc] print:bg-transparent">
          <Info className="size-3 text-blue" />
        </div>
        <p className="font-rubik text-xs text-body">
          Rims left in Rim Genie beyond 30 days will attract a storage fee of{" "}
          <strong>$500 daily</strong>
        </p>
      </div>

      {inv && (
        <RequestModificationDialog
          open={showRequestModification}
          onOpenChange={setShowRequestModification}
          invoice={{
            id: inv.id,
            invoiceNumber: inv.invoiceNumber,
            customerName: inv.customer?.name ?? "",
            total: inv.total,
            paid: totalPaid,
          }}
        />
      )}

      {inv && (
        <RequestModificationDialog
          type="send_to_technician"
          open={showRequestApproval}
          onOpenChange={setShowRequestApproval}
          invoice={{
            id: inv.id,
            invoiceNumber: inv.invoiceNumber,
            customerName: inv.customer?.name ?? "",
            total: inv.total,
            paid: totalPaid,
          }}
        />
      )}

      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent>
          <div className="flex flex-col items-center gap-6 px-3 pt-4 pb-3">
            <div className="flex flex-col items-center gap-4">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full border-8 border-error-50 bg-error-100">
                <Trash2 className="size-6 text-destructive" />
              </div>
              <div className="flex flex-col items-center gap-2 text-center">
                <DialogTitle>Delete invoice</DialogTitle>
                <DialogDescription>
                  Are you sure you want to delete this invoice?
                  <br />
                  It will be removed from all lists, but its record is kept.
                </DialogDescription>
              </div>
            </div>
            <DialogFooter>
              <DialogClose
                render={
                  <Button variant="ghost" type="button">
                    Cancel
                  </Button>
                }
              />
              <Button
                color="destructive"
                className="w-32"
                onClick={() => deleteInvoice.mutate({ id: invoiceId })}
                disabled={deleteInvoice.isPending}
              >
                Delete
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
