/**
 * API Route for Stock Locations
 *
 * GET /api/inventory/locations - List stock locations
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const url = new URL(request.url);
    const usage = url.searchParams.get("usage") as 'internal' | 'view' | 'supplier' | 'customer' | 'inventory' | 'production' | null;
    const parentId = url.searchParams.get("parentId");
    const activeOnly = url.searchParams.get("activeOnly") !== "false";
    const limit = parseInt(url.searchParams.get("limit") || "200");

    const client = createOdooFleetClient();
    const locations = await client.getStockLocations({
      usage: usage || undefined,
      parentId: parentId ? parseInt(parentId) : undefined,
      activeOnly,
      limit,
    });

    // Build a tree structure for easier UI consumption
    const buildTree = (locations: any[], parentId: number | null = null): any[] => {
      return locations
        .filter(loc => {
          const locParent = Array.isArray(loc.location_id) ? loc.location_id[0] : loc.location_id;
          return locParent === parentId || (parentId === null && !locParent);
        })
        .map(loc => ({
          ...loc,
          children: buildTree(locations, loc.id),
        }));
    };

    const tree = buildTree(locations);

    return json({ locations, tree, count: locations.length });
  } catch (error) {
    console.error("Stock Locations API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch locations" },
      { status: 500 }
    );
  }
}
