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

import { user } from "./auth";
import { invoice } from "./invoice";
import { location } from "./location";
import { quoteVehicleTypeEnum, rimMaterialEnum } from "./manage";

// ─── Enum ─────────────────────────────────────────────────────────────────────

export const quoteStatusEnum = pgEnum("quote_status", [
  "draft",
  "finalized",
  "pending",
  "in_progress",
  "completed",
  "pending_finalization",
]);

export const quoteDiscountTypeEnum = pgEnum("quote_discount_type", ["percent", "fixed"]);

// ─── Types ────────────────────────────────────────────────────────────────────

export type JobTypeEntry = {
  // Dynamic job-type key from the catalog `job_type` table.
  type: string;
  input?: string;
  workTypes?: string[];
  rimAvailable?: boolean;
  needsBuildUp?: boolean;
  comments?: string;
  subType?: string;
  // Module-specific selections
  unit?: "single" | "pair";
  removalIncluded?: boolean;
  scope?: "set" | "rim";
  colorCount?: number;
  colors?: string[];
};

// ─── Tables ───────────────────────────────────────────────────────────────────

export const customer = pgTable(
  "customer",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text("name").notNull(),
    phone: text("phone").notNull().unique(),
    email: text("email"),
    birthdayDay: integer("birthday_day"),
    birthdayMonth: integer("birthday_month"),
    isVip: boolean("is_vip").default(false).notNull(),
    discount: integer("discount"),
    communicationPreference: text("communication_preference").default("sms").notNull(),
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("customer_phone_idx").on(table.phone),
    index("customer_deletedAt_idx").on(table.deletedAt),
  ],
);

export const quote = pgTable(
  "quote",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    quoteNumber: serial("quote_number").notNull(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customer.id, { onDelete: "restrict" }),
    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    // Where the work was actually taken in, stamped from the session at creation.
    // Previously the branch was inferred from the creator's *profile* location, which
    // is a mutable, single-valued field — so a quote raised by anyone assigned to more
    // than one branch became invisible at every branch but their primary one.
    locationId: text("location_id").references(() => location.id, { onDelete: "restrict" }),
    status: quoteStatusEnum("status").default("draft").notNull(),
    jobRack: text("job_rack"),
    comments: text("comments"),
    customerReason: text("customer_reason"),
    fullDiagnosticConsent: boolean("full_diagnostic_consent").default(false).notNull(),
    validUntil: timestamp("valid_until"),
    subtotal: integer("subtotal").default(0).notNull(),
    discountType: quoteDiscountTypeEnum("discount_type").default("percent").notNull(),
    discountPercent: integer("discount_percent").default(0).notNull(),
    discountFixedCents: integer("discount_fixed_cents").default(0).notNull(),
    vipDiscountPercent: integer("vip_discount_percent").default(0).notNull(),
    rewardDiscountPercent: integer("reward_discount_percent").default(0).notNull(),
    discountAmount: integer("discount_amount").default(0).notNull(),
    total: integer("total").default(0).notNull(),
    finalizedAt: timestamp("finalized_at"),
    finalizedById: text("finalized_by_id").references(() => user.id, { onDelete: "restrict" }),
    sentToCashierAt: timestamp("sent_to_cashier_at"),
    deletedAt: timestamp("deleted_at"),
    deletedById: text("deleted_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("quote_customerId_idx").on(table.customerId),
    index("quote_createdById_idx").on(table.createdById),
    index("quote_status_idx").on(table.status),
    index("quote_locationId_idx").on(table.locationId),
    index("quote_deletedAt_idx").on(table.deletedAt),
  ],
);

export const quoteItem = pgTable("quote_item", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  quoteId: text("quote_id")
    .notNull()
    .references(() => quote.id, { onDelete: "cascade" }),
  itemType: text("item_type").default("rim").notNull(),
  vehicleSize: text("vehicle_size"),
  sideOfVehicle: text("side_of_vehicle"),
  damageLevel: text("damage_level"),
  vehicleType: quoteVehicleTypeEnum("vehicle_type"),
  rimMaterial: rimMaterialEnum("rim_material"),
  quantity: integer("quantity").default(1).notNull(),
  unitCost: integer("unit_cost").default(0).notNull(),
  // Welding only: weld length, multiplied against the per-inch unitCost.
  inches: integer("inches"),
  // Display-only diameter for general/tire lines; never multiplies price.
  tireSize: integer("tire_size"),
  jobTypes: jsonb("job_types").$type<JobTypeEntry[]>().default([]).notNull(),
  description: text("description"),
  comments: text("comments"),
  // Recommended but declined by the client: still printed on the quote as NOT INCLUDED,
  // still priced for the client's reference, but kept out of every total.
  isExcluded: boolean("is_excluded").default(false).notNull(),
  // Hand-typed price; opts out of regeneration and welding's per-inch multiplier.
  priceOverridden: boolean("price_overridden").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const termsSignature = pgTable(
  "terms_signature",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    quoteId: text("quote_id")
      .notNull()
      .references(() => quote.id, { onDelete: "cascade" }),
    signatureDataUrl: text("signature_data_url").notNull(),
    signedById: text("signed_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    signedAt: timestamp("signed_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [unique("terms_signature_quoteId_unique").on(table.quoteId)],
);

// ─── Relations ────────────────────────────────────────────────────────────────

export const customerRelations = relations(customer, ({ many }) => ({
  quotes: many(quote),
  invoices: many(invoice),
}));

export const quoteRelations = relations(quote, ({ one, many }) => ({
  customer: one(customer, {
    fields: [quote.customerId],
    references: [customer.id],
  }),
  createdBy: one(user, {
    fields: [quote.createdById],
    references: [user.id],
  }),
  location: one(location, {
    fields: [quote.locationId],
    references: [location.id],
  }),
  items: many(quoteItem),
  invoice: one(invoice, {
    fields: [quote.id],
    references: [invoice.quoteId],
  }),
  termsSignature: one(termsSignature, {
    fields: [quote.id],
    references: [termsSignature.quoteId],
  }),
}));

export const quoteItemRelations = relations(quoteItem, ({ one }) => ({
  quote: one(quote, {
    fields: [quoteItem.quoteId],
    references: [quote.id],
  }),
}));

export const termsSignatureRelations = relations(termsSignature, ({ one }) => ({
  quote: one(quote, {
    fields: [termsSignature.quoteId],
    references: [quote.id],
  }),
  signedBy: one(user, {
    fields: [termsSignature.signedById],
    references: [user.id],
  }),
}));
