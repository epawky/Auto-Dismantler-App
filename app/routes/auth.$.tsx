import type { LoaderFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  // Handle OAuth callback and other auth routes
  const url = new URL(request.url);

  // Skip authentication for login path - handled by auth.login.tsx
  if (url.pathname === "/auth/login") {
    return null;
  }

  await authenticate.admin(request);
  return null;
};
