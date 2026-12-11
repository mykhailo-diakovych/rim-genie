import { db } from "@rim-genie/db";
import { lineTotalCents } from "@rim-genie/db/line-item";
import { quote } from "@rim-genie/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { renderQuotePdf } from "./render-quote-pdf";

export async function getQuotePdf(
  quoteId: string,
): Promise<{ buffer: Buffer; quoteNumber: number } | null> {
  const quoteRow = await db.query.quote.findFirst({
    where: and(eq(quote.id, quoteId), isNull(quote.deletedAt)),
    with: {
      customer: true,
      createdBy: { columns: { name: true } },
      items: {
        orderBy: (i, { asc }) => [asc(i.sortOrder)],
      },
    },
  });

  if (!quoteRow) return null;

  const includedItems = quoteRow.items.filter((i) => !i.isExcluded);
  const excludedItems = quoteRow.items.filter((i) => i.isExcluded);

  const buffer = await renderQuotePdf({
    quoteNumber: quoteRow.quoteNumber,
    createdAt: quoteRow.createdAt,
    customerReason: quoteRow.customerReason,
    fullDiagnosticConsent: quoteRow.fullDiagnosticConsent,
    preparedByName: quoteRow.createdBy?.name ?? null,
    customer: quoteRow.customer
      ? {
          name: quoteRow.customer.name,
          phone: quoteRow.customer.phone,
          email: quoteRow.customer.email,
        }
      : null,
    comments: quoteRow.comments,
    subtotal: quoteRow.subtotal,
    discountPercent: quoteRow.discountPercent,
    discountAmount: quoteRow.discountAmount,
    total: quoteRow.total,
    items: includedItems.map((item) => ({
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
    excludedServices: excludedItems.map((item) => ({
      id: item.id,
      name: item.description ?? item.itemType,
      price: lineTotalCents(item),
    })),
  });

  return { buffer, quoteNumber: quoteRow.quoteNumber };
}
