import { boolean, pgEnum, pgTable, primaryKey, timestamp } from "drizzle-orm/pg-core";

import { ACCESS_MODULES } from "../access";
import { userRoleEnum } from "./auth";

export const accessModuleEnum = pgEnum("access_module", ACCESS_MODULES);

export const roleAccess = pgTable(
  "role_access",
  {
    role: userRoleEnum("role").notNull(),
    module: accessModuleEnum("module").notNull(),
    allowed: boolean("allowed").notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.role, table.module] })],
);
