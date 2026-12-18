import { Outlet, createFileRoute, redirect, useParams } from "@tanstack/react-router";

import { AppFooter } from "@/components/layout/app-footer";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { getAccess } from "@/functions/get-access";
import { getUser } from "@/functions/get-user";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ location }) => {
    const [session, access] = await Promise.all([getUser(), getAccess()]);
    if (!session) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
    return { session, access };
  },
  component: AppLayout,
});

function AppLayout() {
  const params = useParams({ strict: false }) as Record<string, string>;
  const hideSidebar = Object.keys(params).length > 0;

  return (
    <div className="flex h-svh flex-col font-rubik">
      <AppHeader />
      <div className="flex flex-1 overflow-hidden">
        {!hideSidebar && <AppSidebar className="hidden md:flex" />}
        <main className="flex flex-1 flex-col overflow-y-auto">
          {!hideSidebar && <AppSidebar horizontal className="sticky top-0 z-20 md:hidden" />}
          <Outlet />
        </main>
      </div>
      <AppFooter />
    </div>
  );
}
