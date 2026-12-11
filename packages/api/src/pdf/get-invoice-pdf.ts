import { db } from "@rim-genie/db";
import { lineTotalCents } from "@rim-genie/db/line-item";
import { invoice } from "@rim-genie/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { renderInvoicePdf } from "./render-invoice-pdf";

export async function getInvoicePdf(
  invoiceId: string,
): Promise<{ buffer: Buffer; invoiceNumber: number } | null> {
  const invoiceRow = await db.query.invoice.findFirst({
    where: and(eq(invoice.id, invoiceId), isNull(invoice.deletedAt)),
    with: {
      customer: true,
      createdBy: { columns: { name: true } },
      items: {
        orderBy: (i, { asc }) => [asc(i.sortOrder)],
      },
      payments: {
        where: (p, { isNull }) => isNull(p.deletedAt),
        orderBy: (p, { desc }) => [desc(p.createdAt)],
        with: { receivedBy: true },
      },
      quote: {
        with: {
          createdBy: { columns: { name: true } },
          items: {
            where: (i, { eq }) => eq(i.isExcluded, true),
            orderBy: (i, { asc }) => [asc(i.sortOrder)],
          },
        },
      },
    },
  });

  if (!invoiceRow) return null;

  const buffer = await renderInvoicePdf({
    invoiceNumber: invoiceRow.invoiceNumber,
    createdAt: invoiceRow.createdAt,
    customer: invoiceRow.customer,
    subtotal: invoiceRow.subtotal,
    discount: invoiceRow.discount,
    tax: invoiceRow.tax,
    total: invoiceRow.total,
    status: invoiceRow.status,
    notes: invoiceRow.notes,
    customerReason: invoiceRow.quote?.customerReason ?? null,
    // The person who prepared the *quote*, so the customer sees the same name on
    // the invoice as on the quote it came from. The invoice's own createdBy is
    // whoever converted it to an invoice, which is a different question.
    preparedByName: invoiceRow.quote?.createdBy?.name ?? invoiceRow.createdBy?.name ?? null,
    items: invoiceRow.items.map((item) => ({
      id: item.id,
      description: item.description,
      comments: item.comments,
      quantity: item.quantity,
      unitCost: item.unitCost,
      inches: item.inches,
      itemType: item.itemType,
      jobTypes: item.jobTypes,
      priceOverridden: item.priceOverridden,
    })),
    excludedServices: (invoiceRow.quote?.items ?? []).map((item) => ({
      id: item.id,
      name: item.description ?? item.itemType,
      price: lineTotalCents(item),
    })),
    payments: invoiceRow.payments.map((p) => ({
      id: p.id,
      createdAt: p.createdAt,
      mode: p.mode,
      amount: p.amount,
      reference: p.reference,
      receivedByName: p.receivedBy?.name ?? null,
    })),
  });

  return { buffer, invoiceNumber: invoiceRow.invoiceNumber };
}
