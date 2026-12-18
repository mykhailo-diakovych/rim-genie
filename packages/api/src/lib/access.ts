import { eq } from "drizzle-orm";

import { db } from "@rim-genie/db";
import { isConfigurableRole, resolveModules, type AccessModule } from "@rim-genie/db/access";
import { roleAccess } from "@rim-genie/db/schema";

export async function getRoleModules(role: string | null | undefined): Promise<AccessModule[]> {
  if (!isConfigurableRole(role)) return resolveModules(role, []);
  const overrides = await db
    .select({ module: roleAccess.module, allowed: roleAccess.allowed })
    .from(roleAccess)
    .where(eq(roleAccess.role, role));
  return resolveModules(role, overrides);
}

export async function canAccessAny(
  role: string | null | undefined,
  modules: readonly AccessModule[],
): Promise<boolean> {
  const granted = await getRoleModules(role);
  return modules.some((module) => granted.includes(module));
}
