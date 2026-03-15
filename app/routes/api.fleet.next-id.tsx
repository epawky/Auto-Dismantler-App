/**
 * GET /api/fleet/next-id - Get next donor vehicle ID from sequence
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const client = createOdooFleetClient();
    const nextId = await client.getNextDonorId();
    return json({ nextId });
  } catch (error) {
    console.error("Fleet next-id API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to get next ID" },
      { status: 500 }
    );
  }
}
