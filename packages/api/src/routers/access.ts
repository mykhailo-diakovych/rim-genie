import { z } from "zod";

import { db } from "@rim-genie/db";
import { ACCESS_MODULES, CONFIGURABLE_ROLES, resolveModules } from "@rim-genie/db/access";
import { roleAccess } from "@rim-genie/db/schema";

import { adminProcedure } from "../index";

export const accessRouter = {
  matrix: adminProcedure.handler(async () => {
    const rows = await db
      .select({ role: roleAccess.role, module: roleAccess.module, allowed: roleAccess.allowed })
      .from(roleAccess);
    return CONFIGURABLE_ROLES.map((role) => ({
      role,
      modules: resolveModules(
        role,
        rows.filter((row) => row.role === role),
      ),
    }));
  }),

  update: adminProcedure
    .input(
      z.object({
        role: z.enum(CONFIGURABLE_ROLES),
        module: z.enum(ACCESS_MODULES),
        allowed: z.boolean(),
      }),
    )
    .handler(async ({ input }) => {
      await db
        .insert(roleAccess)
        .values(input)
        .onConflictDoUpdate({
          target: [roleAccess.role, roleAccess.module],
          set: { allowed: input.allowed, updatedAt: new Date() },
        });
    }),
};
