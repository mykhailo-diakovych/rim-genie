import { redirect, useRouteContext } from "@tanstack/react-router";

import type { AccessModule } from "@rim-genie/db/access";
import type { UserRole } from "@rim-genie/db/schema";

const ROUTE_ACCESS: Record<string, AccessModule | "admin" | null> = {
  "/dashboard": null,
  "/floor": "floor",
  "/cashier": "cashier",
  "/technician": "technician",
  "/inventory": "inventory",
  "/employees": "admin",
  "/customers": "customers",
  "/manage": "admin",
  "/reports/daily": "admin",
};

export function hasRouteAccess(
  route: string,
  role: string | null | undefined,
  modules: readonly AccessModule[],
): boolean {
  const required = ROUTE_ACCESS[route];
  if (required === null || required === undefined) return true;
  if (required === "admin") return role === "admin";
  return modules.includes(required);
}

export function useModuleAccess() {
  const { session, access } = useRouteContext({ from: "/_app" });
  const role = session.user.role;
  return {
    canAccess: (module: AccessModule) => access.includes(module),
    canOpenRoute: (route: string) => hasRouteAccess(route, role, access),
  };
}

export function requireModule(module: AccessModule) {
  return ({ context }: { context: { access: readonly AccessModule[] } }) => {
    if (!context.access.includes(module)) {
      throw redirect({ to: "/dashboard" });
    }
  };
}

export function requireRoles(roles: UserRole[]) {
  return ({ context }: { context: { session: { user: { role?: string | null } } } }) => {
    const role = context.session.user.role;
    if (!role || !roles.includes(role as UserRole)) {
      throw redirect({ to: "/dashboard" });
    }
  };
}
