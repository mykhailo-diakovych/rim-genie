import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

import type { JobTypeEntry } from "./floor";
import { customer, quote, quoteItem } from "./floor";
import { user } from "./auth";
import { location } from "./location";
import { quoteVehicleTypeEnum, rimMaterialEnum } from "./manage";
import { job, jobPickup } from "./job";

export const invoiceStatusEnum = pgEnum("invoice_status", ["unpaid", "partially_paid", "paid"]);

export type InvoiceStatus = (typeof invoiceStatusEnum.enumValues)[number];

export const paymentModeEnum = pgEnum("payment_mode", [
  "credit_card",
  "debit_card",
  "bank_transfer",
  "cash",
  "cheque",
]);

export type PaymentMode = (typeof paymentModeEnum.enumValues)[number];

export const invoice = pgTable(
  "invoice",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    invoiceNumber: serial("invoice_number").notNull(),
    quoteId: text("quote_id")
      .notNull()
      .references(() => quote.id, { onDelete: "restrict" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customer.id, { onDelete: "restrict" }),
    status: invoiceStatusEnum("status").default("unpaid").notNull(),
    subtotal: integer("subtotal").default(0).notNull(),
    discount: integer("discount").default(0).notNull(),
    tax: integer("tax").default(0).notNull(),
    total: integer("total").default(0).notNull(),
    notes: text("notes"),
    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    // Inherited from the originating quote — see the note on `quote.locationId`.
    locationId: text("location_id").references(() => location.id, { onDelete: "restrict" }),
    deletedAt: timestamp("deleted_at"),
    deletedById: text("deleted_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("invoice_quoteId_unique").on(table.quoteId),
    index("invoice_customerId_idx").on(table.customerId),
    index("invoice_createdById_idx").on(table.createdById),
    index("invoice_status_idx").on(table.status),
    index("invoice_locationId_idx").on(table.locationId),
    index("invoice_deletedAt_idx").on(table.deletedAt),
  ],
);

export const invoiceItem = pgTable(
  "invoice_item",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoice.id, { onDelete: "cascade" }),
    // The quote line this row mirrors.
    quoteItemId: text("quote_item_id").references(() => quoteItem.id, { onDelete: "set null" }),
    itemType: text("item_type").default("rim").notNull(),
    vehicleSize: text("vehicle_size"),
    sideOfVehicle: text("side_of_vehicle"),
    damageLevel: text("damage_level"),
    vehicleType: quoteVehicleTypeEnum("vehicle_type"),
    rimMaterial: rimMaterialEnum("rim_material"),
    quantity: integer("quantity").default(1).notNull(),
    unitCost: integer("unit_cost").default(0).notNull(),
    inches: integer("inches"),
    tireSize: integer("tire_size"),
    jobTypes: jsonb("job_types").$type<JobTypeEntry[]>().default([]).notNull(),
    description: text("description"),
    comments: text("comments"),
    // Mirrors quoteItem.priceOverridden (see lineTotalCents).
    priceOverridden: boolean("price_overridden").default(false).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("invoiceItem_invoiceId_idx").on(table.invoiceId),
    index("invoiceItem_quoteItemId_idx").on(table.quoteItemId),
  ],
);

export const payment = pgTable(
  "payment",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoice.id, { onDelete: "restrict" }),
    amount: integer("amount").notNull(),
    mode: paymentModeEnum("mode").notNull(),
    reference: text("reference"),
    receivedById: text("received_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("payment_invoiceId_idx").on(table.invoiceId),
    index("payment_invoiceId_createdAt_idx").on(table.invoiceId, table.createdAt),
    index("payment_receivedById_idx").on(table.receivedById),
  ],
);

export const invoiceRelations = relations(invoice, ({ one, many }) => ({
  quote: one(quote, {
    fields: [invoice.quoteId],
    references: [quote.id],
  }),
  customer: one(customer, {
    fields: [invoice.customerId],
    references: [customer.id],
  }),
  createdBy: one(user, {
    fields: [invoice.createdById],
    references: [user.id],
  }),
  location: one(location, {
    fields: [invoice.locationId],
    references: [location.id],
  }),
  items: many(invoiceItem),
  payments: many(payment),
  jobs: many(job),
  pickup: one(jobPickup),
}));

export const invoiceItemRelations = relations(invoiceItem, ({ one }) => ({
  invoice: one(invoice, {
    fields: [invoiceItem.invoiceId],
    references: [invoice.id],
  }),
  job: one(job),
}));

export const paymentRelations = relations(payment, ({ one }) => ({
  invoice: one(invoice, {
    fields: [payment.invoiceId],
    references: [invoice.id],
  }),
  receivedBy: one(user, {
    fields: [payment.receivedById],
    references: [user.id],
  }),
}));
