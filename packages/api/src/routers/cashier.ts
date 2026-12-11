import { Effect } from "effect";
import { z } from "zod";
import { and, eq, gte, ilike, isNull, lte, max, or, sql, sum } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { db } from "@rim-genie/db";
import { SENT_TO_CASHIER_STATUS } from "@rim-genie/db/quote-status";
import { customer, invoice, payment, quote } from "@rim-genie/db/schema";

import { adminProcedure, cashierProcedure } from "../index";
import { invoiceAtLocation } from "../lib/classifications";
import { lastPaymentAt } from "../lib/invoice-queries";
import * as InvoiceService from "../services/invoice.service";
import * as PaymentService from "../services/payment.service";
import * as JobService from "../services/job.service";
import * as EmailService from "../services/email.service";
import * as SmsService from "../services/sms.service";
import { CustomerHasNoEmail, CustomerHasNoPhone, InvoiceNotFound } from "../services/errors";
import { runEffect } from "../services/run-effect";
import { createReceiptEmail } from "../emails/receipt-email";
import { createPaymentReminderEmail } from "../emails/payment-reminder-email";

export const cashierRouter = {
  invoices: {
    list: cashierProcedure
      .input(
        z.object({
          status: z.enum(["unpaid", "partially_paid", "paid"]).optional(),
          dateFrom: z.string().datetime().optional(),
          dateTo: z.string().datetime().optional(),
          dateField: z.enum(["invoice", "lastPayment"]).default("invoice"),
          search: z.string().optional(),
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(1).max(100).default(20),
        }),
      )
      .handler(async ({ input, context }) => {
        const conditions: (SQL | undefined)[] = [
          eq(quote.status, SENT_TO_CASHIER_STATUS),
          isNull(invoice.deletedAt),
          isNull(quote.deletedAt),
        ];
        const locId = context.locationId;

        conditions.push(invoiceAtLocation(locId));

        if (input.status) {
          conditions.push(eq(invoice.status, input.status));
        }
        if (input.dateField === "lastPayment") {
          if (input.dateFrom) {
            conditions.push(sql`${lastPaymentAt} >= ${input.dateFrom}::timestamp`);
          }
          if (input.dateTo) {
            conditions.push(sql`${lastPaymentAt} <= ${input.dateTo}::timestamp`);
          }
        } else {
          if (input.dateFrom) conditions.push(gte(invoice.createdAt, new Date(input.dateFrom)));
          if (input.dateTo) conditions.push(lte(invoice.createdAt, new Date(input.dateTo)));
        }
        if (input.search) {
          conditions.push(
            or(
              ilike(customer.name, `%${input.search}%`),
              ilike(customer.phone, `%${input.search}%`),
              sql`${invoice.invoiceNumber}::text ILIKE ${`%${input.search}%`}`,
            ),
          );
        }

        const where = and(...conditions);

        const rows = await db
          .select({
            id: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            status: invoice.status,
            subtotal: invoice.subtotal,
            discount: invoice.discount,
            tax: invoice.tax,
            total: invoice.total,
            notes: invoice.notes,
            createdAt: invoice.createdAt,
            customerName: customer.name,
            customerPhone: customer.phone,
            customerId: customer.id,
            paid: sql<number>`coalesce(${sum(payment.amount)}, 0)::int`,
            lastPaymentAt: max(payment.createdAt),
          })
          .from(invoice)
          .innerJoin(quote, eq(invoice.quoteId, quote.id))
          .innerJoin(customer, eq(invoice.customerId, customer.id))
          .leftJoin(payment, and(eq(payment.invoiceId, invoice.id), isNull(payment.deletedAt)))
          .where(where)
          .groupBy(invoice.id, customer.id)
          .orderBy(
            input.dateField === "lastPayment"
              ? sql`max(${payment.createdAt}) desc nulls last`
              : sql`${invoice.createdAt} desc`,
          )
          .limit(input.pageSize)
          .offset((input.page - 1) * input.pageSize);

        const [countResult] = await db
          .select({ count: sql<number>`count(distinct ${invoice.id})::int` })
          .from(invoice)
          .innerJoin(quote, eq(invoice.quoteId, quote.id))
          .innerJoin(customer, eq(invoice.customerId, customer.id))
          .where(where);

        return {
          rows: rows.map((r) => ({
            ...r,
            balance: r.total - r.paid,
          })),
          total: countResult?.count ?? 0,
        };
      }),

    get: cashierProcedure.input(z.object({ id: z.string() })).handler(async ({ input }) => {
      return db.query.invoice.findFirst({
        where: and(eq(invoice.id, input.id), isNull(invoice.deletedAt)),
        with: {
          customer: true,
          createdBy: true,
          items: { orderBy: (i, { asc }) => [asc(i.sortOrder)] },
          payments: {
            where: (p, { isNull }) => isNull(p.deletedAt),
            orderBy: (p, { desc }) => [desc(p.createdAt)],
            with: { receivedBy: true },
          },
          jobs: { where: (j, { isNull }) => isNull(j.deletedAt) },
          quote: {
            with: {
              items: {
                where: (i, { eq }) => eq(i.isExcluded, true),
                orderBy: (i, { asc }) => [asc(i.sortOrder)],
              },
            },
          },
        },
      });
    }),

    update: cashierProcedure
      .input(
        z.object({
          id: z.string(),
          notes: z.string().optional(),
          discount: z.number().int().min(0).optional(),
          tax: z.number().int().min(0).optional(),
        }),
      )
      .handler(async ({ input }) => {
        const { id, ...fields } = input;
        return runEffect(InvoiceService.updateInvoice(id, fields));
      }),

    delete: adminProcedure
      .input(z.object({ id: z.string() }))
      .handler(async ({ input, context }) => {
        return runEffect(InvoiceService.deleteInvoice(input.id, context.session.user.id));
      }),

    sendReceipt: cashierProcedure
      .input(z.object({ invoiceId: z.string() }))
      .handler(async ({ input }) => {
        return runEffect(
          Effect.gen(function* () {
            const inv = yield* Effect.tryPromise(() =>
              db.query.invoice.findFirst({
                where: and(eq(invoice.id, input.invoiceId), isNull(invoice.deletedAt)),
                with: {
                  customer: true,
                  items: { orderBy: (i, { asc }) => [asc(i.sortOrder)] },
                  payments: {
                    where: (p, { isNull }) => isNull(p.deletedAt),
                    orderBy: (p, { desc }) => [desc(p.createdAt)],
                  },
                },
              }),
            );

            if (!inv) return yield* Effect.fail(new InvoiceNotFound({ id: input.invoiceId }));

            const cust = inv.customer;
            const pref = cust?.communicationPreference ?? "sms";
            const totalPaid = inv.payments.reduce((s, p) => s + p.amount, 0);
            const balance = inv.total - totalPaid;

            if (pref === "email") {
              if (!cust?.email) {
                return yield* Effect.fail(new CustomerHasNoEmail({ customerId: inv.customerId }));
              }

              yield* EmailService.send({
                to: cust.email,
                subject: `Your Rim Genie Receipt — Invoice #${inv.invoiceNumber}`,
                react: createReceiptEmail({
                  customerName: cust.name,
                  invoiceNumber: inv.invoiceNumber,
                  items: inv.items,
                  payments: inv.payments,
                  subtotal: inv.subtotal,
                  discount: inv.discount,
                  tax: inv.tax,
                  total: inv.total,
                  totalPaid,
                  balance,
                }),
              });
            } else {
              if (!cust?.phone) {
                return yield* Effect.fail(new CustomerHasNoPhone({ customerId: inv.customerId }));
              }

              yield* SmsService.send({
                to: cust.phone,
                text: `Hi ${cust.name}, your Rim Genie receipt for invoice ${inv.invoiceNumber}. Total: JMD ${(inv.total / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, Paid: JMD ${(totalPaid / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, Balance: JMD ${(balance / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
              });
            }

            return { success: true as const };
          }),
        );
      }),

    sendReminder: cashierProcedure
      .input(z.object({ invoiceId: z.string() }))
      .handler(async ({ input }) => {
        return runEffect(
          Effect.gen(function* () {
            const inv = yield* Effect.tryPromise(() =>
              db.query.invoice.findFirst({
                where: and(eq(invoice.id, input.invoiceId), isNull(invoice.deletedAt)),
                with: {
                  customer: true,
                  payments: { where: (p, { isNull }) => isNull(p.deletedAt) },
                },
              }),
            );

            if (!inv) return yield* Effect.fail(new InvoiceNotFound({ id: input.invoiceId }));

            const cust = inv.customer;
            const pref = cust?.communicationPreference ?? "sms";
            const totalPaid = inv.payments.reduce((s, p) => s + p.amount, 0);
            const balance = inv.total - totalPaid;

            if (pref === "email") {
              if (!cust?.email) {
                return yield* Effect.fail(new CustomerHasNoEmail({ customerId: inv.customerId }));
              }

              yield* EmailService.send({
                to: cust.email,
                subject: `Payment Reminder — Invoice #${inv.invoiceNumber}`,
                react: createPaymentReminderEmail({
                  customerName: cust.name,
                  invoiceNumber: inv.invoiceNumber,
                  total: inv.total,
                  balance,
                }),
              });
            } else {
              if (!cust?.phone) {
                return yield* Effect.fail(new CustomerHasNoPhone({ customerId: inv.customerId }));
              }

              yield* SmsService.send({
                to: cust.phone,
                text: `Hi ${cust.name}, reminder: invoice ${inv.invoiceNumber} has an outstanding balance of JMD ${(balance / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Please settle before pickup. - Rim Genie`,
              });
            }

            return { success: true as const };
          }),
        );
      }),
  },

  payments: {
    record: cashierProcedure
      .input(
        z.object({
          invoiceId: z.string(),
          amount: z.number().int().min(1),
          mode: z.enum(["credit_card", "debit_card", "bank_transfer", "cash", "cheque"]),
          reference: z.string().optional(),
        }),
      )
      .handler(async ({ input, context }) => {
        return runEffect(
          PaymentService.recordPayment(
            input.invoiceId,
            input.amount,
            input.mode,
            context.session.user.id,
            input.reference,
          ),
        );
      }),

    list: cashierProcedure.input(z.object({ invoiceId: z.string() })).handler(async ({ input }) => {
      return db.query.payment.findMany({
        where: and(eq(payment.invoiceId, input.invoiceId), isNull(payment.deletedAt)),
        orderBy: (p, { desc }) => [desc(p.createdAt)],
        with: { receivedBy: true },
      });
    }),
  },

  jobs: {
    sendToTechnician: cashierProcedure
      .input(z.object({ invoiceId: z.string() }))
      .handler(async ({ input, context }) => {
        return runEffect(
          JobService.sendToTechnician(input.invoiceId, {
            bypassApproval: context.session.user.role === "admin",
          }),
        );
      }),
  },
};
