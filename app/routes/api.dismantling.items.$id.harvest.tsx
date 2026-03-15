/**
 * API Route for Harvesting a Dismantling Item
 *
 * POST /api/dismantling/items/:id/harvest
 *
 * The harvest flow (production-ready):
 * 1. Validate the donor vehicle
 * 2. Resolve the destination stock location (WH/Stock/Harvested)
 * 3. Resolve the correct product.product (e.g., "Hood - R56")
 * 4. Create a unique lot/serial record via ir.sequence
 * 5. Create inventory via stock.move with correct UoM
 * 6. Store donor link on the lot (full traceability)
 * 7. Link the created lot/move back to the dismantle line
 * 8. Mark the line harvested and update plan counts
 *
 * Wizard data (what the tech sets):
 * - condition: A/B/C/D/X (required for proper grading)
 * - bin_location: Physical shelf/bin (e.g., "A-12-3")
 * - saleable: Is this part ready for sale?
 * - notes: Tech notes about the part
 * - price: Override value (optional)
 * - location_id: Specific stock location (optional)
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

// Harvest wizard input from tech
interface HarvestRequest {
  // Condition grading (A=Excellent, B=Good, C=Fair, D=Poor, X=Scrap)
  condition?: 'A' | 'B' | 'C' | 'D' | 'X';
  // Physical bin/shelf location (e.g., "A-12-3", "Row5-Shelf2")
  bin_location?: string;
  // Is this part ready for sale?
  saleable?: boolean;
  // Tech notes about condition, defects, etc.
  notes?: string;
  // Override price (defaults to expected value from plan)
  price?: number;
  // Specific stock location ID (defaults to Harvested location)
  location_id?: number;
}

export async function action({ params, request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const itemId = parseInt(params.id || "0");

  if (!itemId) {
    return json({ error: "Item ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();
    const data = await request.json() as HarvestRequest;

    // Harvest the item - full production workflow
    const result = await client.harvestDismantleItem(itemId, data);

    // Get product name for the message
    const productName = Array.isArray(result.lot.product_id)
      ? result.lot.product_id[1]
      : 'Part';

    // Build location string
    let locationStr = result.item.x_storage_location || 'Harvested';

    // Build condition string
    const conditionLabels: Record<string, string> = {
      'A': 'Excellent',
      'B': 'Good',
      'C': 'Fair',
      'D': 'Poor',
      'X': 'Scrap',
    };
    const conditionLabel = conditionLabels[result.lot.x_condition_grade || result.lot.x_condition || 'B'] || 'Unknown';

    return json({
      success: true,
      lot: result.lot,
      item: result.item,
      move: result.move,
      message: `Harvested "${productName}" (${conditionLabel}) → ${locationStr}`,
      serial: result.lot.name,
      saleable: result.lot.x_saleable,
    });
  } catch (error) {
    console.error("Harvest API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to harvest item" },
      { status: 500 }
    );
  }
}
