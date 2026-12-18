import type { RouterClient } from "@orpc/server";
import { asc, isNull } from "drizzle-orm";

import { db } from "@rim-genie/db";
import { location } from "@rim-genie/db/schema";

import { protectedProcedure, publicProcedure } from "../index";
import { accessRouter } from "./access";
import { cashierRouter } from "./cashier";
import { catalogRouter } from "./catalog";
import { dashboardRouter } from "./dashboard";
import { discountRouter } from "./discount";
import { employeesRouter } from "./employees";
import { floorRouter } from "./floor";
import { inventoryRouter } from "./inventory";
import { invoiceModificationRouter } from "./invoice-modification";
import { jobsRouter } from "./jobs";
import { loyaltyRouter } from "./loyalty";
import { manageRouter } from "./manage";
import { notificationRouter } from "./notification";
import { proofsRouter } from "./proofs";
import { reportRouter } from "./report";
import { searchRouter } from "./search";
import { technicianRouter } from "./technician";

export const appRouter = {
  healthCheck: publicProcedure.handler(() => {
    return "OK";
  }),
  privateData: protectedProcedure.handler(({ context }) => ({
    message: "This is private",
    user: context.session.user,
  })),
  locations: publicProcedure.handler(() => {
    return db
      .select({ id: location.id, name: location.name })
      .from(location)
      .where(isNull(location.deletedAt))
      .orderBy(asc(location.name));
  }),
  access: accessRouter,
  cashier: cashierRouter,
  catalog: catalogRouter,
  discount: discountRouter,
  employees: employeesRouter,
  floor: floorRouter,
  inventory: inventoryRouter,
  invoiceModification: invoiceModificationRouter,
  jobs: jobsRouter,
  loyalty: loyaltyRouter,
  manage: manageRouter,
  notifications: notificationRouter,
  proofs: proofsRouter,
  report: reportRouter,
  search: searchRouter,
  technician: technicianRouter,
  dashboard: dashboardRouter,
};
export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
