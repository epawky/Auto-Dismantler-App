/**
 * API Route for fetching all Odoo fields on a model
 *
 * GET /api/fleet/all-fields?model=fleet.vehicle
 *
 * Returns all fields with their metadata
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "../services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const model = url.searchParams.get("model") || "fleet.vehicle";
  const filter = url.searchParams.get("filter"); // Optional: filter by name pattern

  try {
    const client = createOdooFleetClient();
    await client.authenticate();

    // Use fields_get to retrieve all field metadata
    const fieldsData = await client.execute(model, "fields_get", [[]], {
      attributes: ["type", "selection", "string", "help", "required"],
    });

    if (!fieldsData) {
      return json({ error: `Could not get fields for ${model}` }, { status: 404 });
    }

    // Filter and format the fields
    let fields = Object.entries(fieldsData).map(([name, info]: [string, any]) => ({
      name,
      type: info.type,
      label: info.string,
      required: info.required,
      selection: info.selection,
    }));

    // Filter by name pattern if provided
    if (filter) {
      const filterLower = filter.toLowerCase();
      fields = fields.filter(f =>
        f.name.toLowerCase().includes(filterLower) ||
        (f.label && f.label.toLowerCase().includes(filterLower))
      );
    }

    // Sort by name
    fields.sort((a, b) => a.name.localeCompare(b.name));

    // Get selection fields specifically
    const selectionFields = fields.filter(f => f.type === "selection" && f.selection);

    return json({
      success: true,
      model,
      totalFields: Object.keys(fieldsData).length,
      filteredFields: fields.length,
      selectionFields: selectionFields.length,
      fields,
      selectionFieldDetails: selectionFields,
    });
  } catch (error) {
    console.error("Error fetching fields:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch fields" },
      { status: 500 }
    );
  }
}
