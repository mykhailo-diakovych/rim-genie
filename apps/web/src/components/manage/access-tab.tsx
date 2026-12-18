import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import type { AccessModule, ConfigurableRole } from "@rim-genie/db/access";
import { ACCESS_MODULES } from "@rim-genie/db/access";

import { Checkbox } from "@/components/ui/checkbox";
import { client, orpc } from "@/utils/orpc";

const ROLE_LABELS: Record<ConfigurableRole, string> = {
  floorManager: "Floor Manager",
  cashier: "Cashier",
  technician: "Technician",
  manager: "Manager",
};

const MODULE_LABELS: Record<AccessModule, string> = {
  floor: "Floor",
  cashier: "Cashier",
  technician: "Technician",
  inventory: "Inventory",
  customers: "Customers",
};

interface AccessChange {
  role: ConfigurableRole;
  module: AccessModule;
  allowed: boolean;
}

export function AccessTab() {
  const queryClient = useQueryClient();
  const { data: matrix, isLoading } = useQuery(orpc.access.matrix.queryOptions());

  const updateMutation = useMutation({
    mutationFn: (change: AccessChange) => client.access.update(change),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.access.matrix.key() });
      toast.success("Access updated");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const pending = updateMutation.isPending ? updateMutation.variables : undefined;

  return (
    <div className="flex flex-col gap-3">
      <p className="font-rubik text-sm leading-4.5 text-label">
        Choose which sections each role can open. Admins always have full access. Changes apply
        immediately.
      </p>

      <div className="overflow-x-auto rounded-xl border border-card-line bg-white shadow-card">
        <table className="w-full font-rubik text-sm">
          <thead>
            <tr className="border-b border-field-line text-left text-xs text-label">
              <th className="px-3 py-2 font-normal">Role</th>
              {ACCESS_MODULES.map((module) => (
                <th key={module} className="px-3 py-2 text-center font-normal">
                  {MODULE_LABELS[module]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading
              ? Array.from({ length: 4 }, (_, i) => (
                  <tr key={i} className="animate-pulse border-b border-field-line last:border-b-0">
                    <td colSpan={ACCESS_MODULES.length + 1} className="px-3 py-2.5">
                      <div className="h-4 w-full rounded bg-page" />
                    </td>
                  </tr>
                ))
              : matrix?.map(({ role, modules }) => (
                  <tr key={role} className="border-b border-field-line last:border-b-0">
                    <td className="px-3 py-2.5 whitespace-nowrap text-body">{ROLE_LABELS[role]}</td>
                    {ACCESS_MODULES.map((module) => {
                      const allowed =
                        pending?.role === role && pending.module === module
                          ? pending.allowed
                          : modules.includes(module);
                      return (
                        <td key={module} className="px-3 py-2.5">
                          <div className="flex justify-center">
                            <Checkbox
                              checked={allowed}
                              disabled={updateMutation.isPending}
                              aria-label={`${ROLE_LABELS[role]}: ${MODULE_LABELS[module]}`}
                              onCheckedChange={(checked) =>
                                updateMutation.mutate({ role, module, allowed: checked })
                              }
                            />
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      <p className="font-rubik text-xs leading-3.5 text-label">
        Customers lets a role view customer records; editing customers also needs Floor. On the
        Technician board only technicians can accept and complete jobs.
      </p>
    </div>
  );
}
