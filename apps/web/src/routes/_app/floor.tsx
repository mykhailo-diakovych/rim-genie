import { createFileRoute, Outlet } from "@tanstack/react-router";

import { requireModule } from "@/lib/route-permissions";

export const Route = createFileRoute("/_app/floor")({
  beforeLoad: requireModule("floor"),
  component: () => <Outlet />,
});
