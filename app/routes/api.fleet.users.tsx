/**
 * GET /api/fleet/users - Get users for inspector selection
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const client = createOdooFleetClient();
    const users = await client.getUsers();
    return json({ users });
  } catch (error) {
    console.error("Fleet users API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch users" },
      { status: 500 }
    );
  }
}
