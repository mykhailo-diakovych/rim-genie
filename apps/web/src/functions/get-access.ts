import { getRoleModules } from "@rim-genie/api/lib/access";
import { createServerFn } from "@tanstack/react-start";

import { authMiddleware } from "@/middleware/auth";

export const getAccess = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(({ context }) => getRoleModules(context.session?.user.role));
