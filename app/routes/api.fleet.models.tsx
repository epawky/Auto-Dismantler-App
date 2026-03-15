/**
 * GET /api/fleet/models - Get vehicle models
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const client = createOdooFleetClient();
    const models = await client.getVehicleModels();
    return json({ models });
  } catch (error) {
    console.error("Fleet models API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch models" },
      { status: 500 }
    );
  }
}
