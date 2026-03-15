/**
 * GET /api/fleet/stages - Get vehicle workflow stages
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const client = createOdooFleetClient();
    const stages = await client.getStages();
    return json({ stages });
  } catch (error) {
    console.error("Fleet stages API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch stages" },
      { status: 500 }
    );
  }
}
