import type { UserRole } from "./schema/auth";

export const ACCESS_MODULES = ["floor", "cashier", "technician", "inventory", "customers"] as const;

export type AccessModule = (typeof ACCESS_MODULES)[number];

export const CONFIGURABLE_ROLES = [
  "floorManager",
  "cashier",
  "technician",
  "manager",
] as const satisfies readonly UserRole[];

export type ConfigurableRole = (typeof CONFIGURABLE_ROLES)[number];

export const DEFAULT_ROLE_ACCESS: Record<ConfigurableRole, readonly AccessModule[]> = {
  floorManager: ["floor", "inventory", "customers"],
  cashier: ["cashier", "inventory", "customers"],
  technician: ["technician"],
  manager: ["cashier", "technician", "inventory", "customers"],
};

interface AccessOverride {
  module: AccessModule;
  allowed: boolean;
}

export function isConfigurableRole(role: string | null | undefined): role is ConfigurableRole {
  return CONFIGURABLE_ROLES.includes(role as ConfigurableRole);
}

export function resolveModules(
  role: string | null | undefined,
  overrides: readonly AccessOverride[],
): AccessModule[] {
  if (role === "admin") return [...ACCESS_MODULES];
  if (!isConfigurableRole(role)) return [];
  const defaults = DEFAULT_ROLE_ACCESS[role];
  return ACCESS_MODULES.filter((module) => {
    const override = overrides.find((o) => o.module === module);
    return override ? override.allowed : defaults.includes(module);
  });
}
