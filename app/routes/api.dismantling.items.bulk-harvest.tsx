/**
 * API Route for Bulk Harvesting Dismantling Items
 *
 * POST /api/dismantling/items/bulk-harvest - Harvest multiple items at once
 *
 * For bulk operations, all items get the same condition/location.
 * For individual control, use the single-item harvest endpoint.
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type HarvestWizardData } from "~/services/odoo-fleet.server";

interface BulkHarvestRequest {
  itemIds: number[];
  // Common harvest settings for all items
  condition?: 'A' | 'B' | 'C' | 'D' | 'X';
  bin_location?: string;
  saleable?: boolean;
  notes?: string;
  location_id?: number;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const data = await request.json() as BulkHarvestRequest;

    if (!data.itemIds || !Array.isArray(data.itemIds) || data.itemIds.length === 0) {
      return json({ error: "itemIds array is required" }, { status: 400 });
    }

    const client = createOdooFleetClient();
    const results: { success: any[]; failed: any[] } = { success: [], failed: [] };

    // Build common harvest data for all items
    const harvestData: Partial<HarvestWizardData> = {
      condition: data.condition,
      bin_location: data.bin_location,
      saleable: data.saleable,
      notes: data.notes,
      location_id: data.location_id,
    };

    for (const itemId of data.itemIds) {
      try {
        const result = await client.harvestDismantleItem(itemId, harvestData);

        results.success.push({
          itemId,
          lot: result.lot,
          serial: result.lot.name,
          saleable: result.lot.x_saleable,
        });
      } catch (error) {
        results.failed.push({
          itemId,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    return json({
      success: true,
      harvested: results.success.length,
      failed: results.failed.length,
      results,
      message: `Harvested ${results.success.length} items, ${results.failed.length} failed`,
    });
  } catch (error) {
    console.error("Bulk Harvest API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to bulk harvest" },
      { status: 500 }
    );
  }
}
