import { Cause, Effect } from "effect";
import { and, asc, eq, inArray, or, isNull, sql } from "drizzle-orm";

import { db } from "@rim-genie/db";
import { PENDING_FINALIZATION_STATUS, SENT_TO_CASHIER_STATUS } from "@rim-genie/db/quote-status";
import {
  invoice,
  invoiceAuditEvent,
  invoiceModificationRequest,
  job,
  payment,
  quote,
  user,
} from "@rim-genie/db/schema";
import type { InvoiceApprovalType } from "@rim-genie/db/schema";
import { env } from "@rim-genie/env/server";

import { createInvoiceModificationRequestEmail } from "../emails/invoice-modification-request-email";
import * as EmailService from "./email.service";
import {
  InvalidModificationApprover,
  InvoiceModificationAlreadyPending,
  InvoiceModificationAlreadyResolved,
  InvoiceModificationNotAssigned,
  InvoiceModificationNotFound,
  InvoiceNotFound,
  InvoiceNotInCashierQueue,
  JobsAlreadyCreated,
  TechnicianApprovalNotNeeded,
} from "./errors";
import * as NotificationService from "./notification.service";

const PENDING_UNIQUE_INDEX = "invoice_modification_request_one_pending";

export function requestUrl(requestId: string) {
  return `${env.BETTER_AUTH_URL}/modification-requests/${requestId}`;
}

export function listActiveAdmins() {
  return Effect.tryPromise(() =>
    db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(and(eq(user.role, "admin"), or(eq(user.banned, false), isNull(user.banned))))
      .orderBy(asc(user.name)),
  );
}

function isPendingConflict(error: unknown) {
  return constraintOf(error) === PENDING_UNIQUE_INDEX;
}

class LeftCashierQueue extends Error {}
class JobsExist extends Error {}

const JOB_ITEM_UNIQUE = "job_invoiceItemId_unique";

function constraintOf(error: unknown) {
  const e = error as { constraint?: string; cause?: { constraint?: string } } | undefined;
  return e?.cause?.constraint ?? e?.constraint;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A request that can no longer be acted on (its invoice was deleted, or the jobs were
// created another way) is closed so it stops blocking new requests and banners.
export async function cancelPendingRequests(
  tx: Tx,
  invoiceIds: string[],
  type?: InvoiceApprovalType,
) {
  if (invoiceIds.length === 0) return;
  await tx
    .update(invoiceModificationRequest)
    .set({ status: "cancelled", resolvedAt: new Date() })
    .where(
      and(
        inArray(invoiceModificationRequest.invoiceId, invoiceIds),
        eq(invoiceModificationRequest.status, "pending"),
        type ? eq(invoiceModificationRequest.type, type) : undefined,
      ),
    );
}

const COPY: Record<
  InvoiceApprovalType,
  {
    requested: "modification_requested" | "technician_approval_requested";
    approved: "modification_approved" | "technician_approval_approved";
    rejected: "modification_rejected" | "technician_approval_rejected";
    notificationTitle: string;
    action: (invoiceNumber: number) => string;
    emailSubject: string;
  }
> = {
  modification: {
    requested: "modification_requested",
    approved: "modification_approved",
    rejected: "modification_rejected",
    notificationTitle: "Invoice Modification Requested",
    action: (n) => `requested a modification to Invoice #${n}`,
    emailSubject: "Invoice Modification Request",
  },
  send_to_technician: {
    requested: "technician_approval_requested",
    approved: "technician_approval_approved",
    rejected: "technician_approval_rejected",
    notificationTitle: "Admin Approval Requested",
    action: (n) => `requested approval to send Invoice #${n} to the Technician`,
    emailSubject: "Admin Approval Request",
  },
};

export function invoiceBalance(invoiceId: string) {
  return Effect.tryPromise(async () => {
    const [row] = await db
      .select({
        total: invoice.total,
        paid: sql<number>`coalesce((select sum(${payment.amount}) from ${payment} where ${payment.invoiceId} = ${invoice.id} and ${payment.deletedAt} is null), 0)::int`,
      })
      .from(invoice)
      .where(eq(invoice.id, invoiceId));
    return row ? row.total - row.paid : 0;
  });
}

export function liveJobCount(invoiceId: string) {
  return Effect.tryPromise(async () => {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(job)
      .where(and(eq(job.invoiceId, invoiceId), isNull(job.deletedAt)));
    return row?.count ?? 0;
  });
}

export function hasApprovedTechnicianRequest(invoiceId: string) {
  return Effect.tryPromise(async () => {
    const row = await db.query.invoiceModificationRequest.findFirst({
      where: and(
        eq(invoiceModificationRequest.invoiceId, invoiceId),
        eq(invoiceModificationRequest.type, "send_to_technician"),
        eq(invoiceModificationRequest.status, "approved"),
      ),
      columns: { id: true },
    });
    return !!row;
  });
}

export function requestModification(input: {
  invoiceId: string;
  requestedById: string;
  assignedAdminId: string;
  reason?: string;
  type?: InvoiceApprovalType;
}) {
  return Effect.gen(function* () {
    const type = input.type ?? "modification";
    const copy = COPY[type];
    const inv = yield* Effect.tryPromise(() =>
      db.query.invoice.findFirst({
        where: and(eq(invoice.id, input.invoiceId), isNull(invoice.deletedAt)),
        columns: { id: true, invoiceNumber: true },
        with: {
          customer: { columns: { name: true } },
          quote: { columns: { status: true } },
        },
      }),
    );
    if (!inv) return yield* Effect.fail(new InvoiceNotFound({ id: input.invoiceId }));
    if (inv.quote.status !== SENT_TO_CASHIER_STATUS) {
      return yield* Effect.fail(new InvoiceNotInCashierQueue({ invoiceId: input.invoiceId }));
    }
    if (type === "send_to_technician") {
      if ((yield* liveJobCount(input.invoiceId)) > 0) {
        return yield* Effect.fail(new JobsAlreadyCreated({ invoiceId: input.invoiceId }));
      }
      if ((yield* invoiceBalance(input.invoiceId)) <= 0) {
        return yield* Effect.fail(new TechnicianApprovalNotNeeded({ invoiceId: input.invoiceId }));
      }
    }

    const admins = yield* listActiveAdmins();
    const admin = admins.find((a) => a.id === input.assignedAdminId);
    if (!admin) {
      return yield* Effect.fail(new InvalidModificationApprover({ userId: input.assignedAdminId }));
    }

    const reason = input.reason?.trim() || null;
    const request = yield* Effect.tryPromise({
      try: () =>
        db.transaction(async (tx) => {
          const [row] = await tx
            .insert(invoiceModificationRequest)
            .values({
              invoiceId: input.invoiceId,
              requestedById: input.requestedById,
              assignedAdminId: admin.id,
              type,
              reason,
            })
            .returning();
          await tx.insert(invoiceAuditEvent).values({
            invoiceId: input.invoiceId,
            modificationRequestId: row!.id,
            type: copy.requested,
            actorId: input.requestedById,
            details: { reason },
          });
          return row!;
        }),
      catch: (error) =>
        isPendingConflict(error)
          ? new InvoiceModificationAlreadyPending({ invoiceId: input.invoiceId })
          : new Cause.UnknownException(error),
    });

    const [cashier] = yield* Effect.tryPromise(() =>
      db.select({ name: user.name }).from(user).where(eq(user.id, input.requestedById)),
    );
    const cashierName = cashier?.name ?? "A cashier";

    yield* NotificationService.create({
      type: "invoice_modification_request",
      title: copy.notificationTitle,
      message: `${cashierName} ${copy.action(inv.invoiceNumber)} (${inv.customer.name})`,
      recipientId: admin.id,
      referenceId: request.id,
      referenceType: "invoice_modification_request",
    });

    // The request is already on record; a failed email is reported back, never rolled back.
    const emailError = yield* EmailService.send({
      to: admin.email,
      subject: `${copy.emailSubject} — Invoice #${inv.invoiceNumber}`,
      react: createInvoiceModificationRequestEmail({
        type,
        adminName: admin.name,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customer.name,
        cashierName,
        reason,
        requestUrl: requestUrl(request.id),
      }),
    }).pipe(
      Effect.as(null),
      Effect.catchAll((error) => Effect.succeed(error.reason)),
    );

    return { request, emailError };
  });
}

export function getPendingForInvoice(
  invoiceId: string,
  type: InvoiceApprovalType = "modification",
) {
  return Effect.tryPromise(() =>
    db.query.invoiceModificationRequest.findFirst({
      where: and(
        eq(invoiceModificationRequest.invoiceId, invoiceId),
        eq(invoiceModificationRequest.type, type),
        eq(invoiceModificationRequest.status, "pending"),
      ),
      with: {
        requestedBy: { columns: { id: true, name: true } },
        assignedAdmin: { columns: { id: true, name: true } },
      },
    }),
  ).pipe(Effect.map((r) => r ?? null));
}

export function listHistory(invoiceId: string) {
  return Effect.tryPromise(() =>
    db.query.invoiceAuditEvent.findMany({
      where: eq(invoiceAuditEvent.invoiceId, invoiceId),
      orderBy: (e, { asc }) => [asc(e.createdAt)],
      with: {
        actor: { columns: { id: true, name: true } },
        modificationRequest: {
          columns: { reason: true },
          with: { assignedAdmin: { columns: { id: true, name: true } } },
        },
      },
    }),
  );
}

export function getById(requestId: string, viewerId: string) {
  return Effect.gen(function* () {
    const request = yield* Effect.tryPromise(() =>
      db.query.invoiceModificationRequest.findFirst({
        where: eq(invoiceModificationRequest.id, requestId),
        with: {
          requestedBy: { columns: { id: true, name: true } },
          assignedAdmin: { columns: { id: true, name: true } },
          resolvedBy: { columns: { id: true, name: true } },
          invoice: {
            with: {
              customer: { columns: { id: true, name: true, phone: true } },
              items: { orderBy: (i, { asc }) => [asc(i.sortOrder)] },
              payments: {
                where: (p, { isNull }) => isNull(p.deletedAt),
                columns: { amount: true },
              },
              quote: { columns: { id: true, status: true } },
            },
          },
        },
      }),
    );
    if (!request || request.invoice.deletedAt) {
      return yield* Effect.fail(new InvoiceModificationNotFound({ id: requestId }));
    }

    const { payments, ...inv } = request.invoice;
    return {
      ...request,
      invoice: { ...inv, paid: payments.reduce((s, p) => s + p.amount, 0) },
      canRespond: request.status === "pending" && request.assignedAdminId === viewerId,
    };
  });
}

// A modification approval hands the invoice back to the floor; a technician approval creates
// the jobs. Payments and line ids are untouched either way.
export function respond(input: { requestId: string; adminId: string; approve: boolean }) {
  return Effect.gen(function* () {
    const request = yield* Effect.tryPromise(() =>
      db.query.invoiceModificationRequest.findFirst({
        where: eq(invoiceModificationRequest.id, input.requestId),
        with: {
          invoice: {
            columns: { id: true, quoteId: true, deletedAt: true },
            with: { items: { columns: { id: true } } },
          },
        },
      }),
    );
    if (!request || request.invoice.deletedAt) {
      return yield* Effect.fail(new InvoiceModificationNotFound({ id: input.requestId }));
    }
    if (request.status !== "pending") {
      return yield* Effect.fail(new InvoiceModificationAlreadyResolved({ id: input.requestId }));
    }
    if (request.assignedAdminId !== input.adminId) {
      return yield* Effect.fail(new InvoiceModificationNotAssigned({ id: input.requestId }));
    }

    const copy = COPY[request.type];
    const status = input.approve ? "approved" : "rejected";
    const outcome = yield* Effect.tryPromise({
      try: () =>
        db.transaction(async (tx) => {
          const [resolved] = await tx
            .update(invoiceModificationRequest)
            .set({ status, resolvedById: input.adminId, resolvedAt: new Date() })
            .where(
              and(
                eq(invoiceModificationRequest.id, input.requestId),
                eq(invoiceModificationRequest.status, "pending"),
              ),
            )
            .returning();
          if (!resolved) return "already_resolved" as const;

          if (input.approve && request.type === "send_to_technician") {
            const [inQueue] = await tx
              .select({ id: quote.id })
              .from(quote)
              .where(
                and(
                  eq(quote.id, request.invoice.quoteId),
                  eq(quote.status, SENT_TO_CASHIER_STATUS),
                  isNull(quote.deletedAt),
                ),
              );
            if (!inQueue) throw new LeftCashierQueue();
            const [existing] = await tx
              .select({ count: sql<number>`count(*)::int` })
              .from(job)
              .where(and(eq(job.invoiceId, request.invoiceId), isNull(job.deletedAt)));
            if (existing && existing.count > 0) throw new JobsExist();
            if (request.invoice.items.length > 0) {
              await tx.insert(job).values(
                request.invoice.items.map((item) => ({
                  invoiceId: request.invoiceId,
                  invoiceItemId: item.id,
                })),
              );
            }
          } else if (input.approve) {
            const [moved] = await tx
              .update(quote)
              .set({ status: PENDING_FINALIZATION_STATUS })
              .where(
                and(
                  eq(quote.id, request.invoice.quoteId),
                  eq(quote.status, SENT_TO_CASHIER_STATUS),
                  isNull(quote.deletedAt),
                ),
              )
              .returning({ id: quote.id });
            if (!moved) throw new LeftCashierQueue();
          }

          await tx.insert(invoiceAuditEvent).values({
            invoiceId: request.invoiceId,
            modificationRequestId: request.id,
            type: input.approve ? copy.approved : copy.rejected,
            actorId: input.adminId,
            fromStatus:
              input.approve && request.type === "modification" ? SENT_TO_CASHIER_STATUS : null,
            toStatus:
              input.approve && request.type === "modification" ? PENDING_FINALIZATION_STATUS : null,
          });
          return resolved;
        }),
      catch: (error) =>
        error instanceof LeftCashierQueue
          ? new InvoiceNotInCashierQueue({ invoiceId: request.invoiceId })
          : error instanceof JobsExist || constraintOf(error) === JOB_ITEM_UNIQUE
            ? new JobsAlreadyCreated({ invoiceId: request.invoiceId })
            : new Cause.UnknownException(error),
    });

    if (outcome === "already_resolved") {
      return yield* Effect.fail(new InvoiceModificationAlreadyResolved({ id: input.requestId }));
    }
    return outcome;
  });
}
