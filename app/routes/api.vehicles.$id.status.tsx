/**
 * API Route for Vehicle Status Workflow
 *
 * GET  /api/vehicles/:id/status - Get current status and available transitions
 * PUT  /api/vehicles/:id/status - Update vehicle status (with validation)
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

// Define the workflow transitions
const WORKFLOW = {
  arrived: {
    label: "Arrived",
    next: ["inspection_pending"],
    canTransition: () => true,
  },
  inspection_pending: {
    label: "Inspection Pending",
    next: ["inspected", "arrived"],
    canTransition: () => true,
  },
  inspected: {
    label: "Inspected",
    next: ["dismantling", "inspection_pending"],
    canTransition: (vehicle: any) => {
      // Must have at least one inspection with overall_condition set
      return vehicle.x_inspection_count > 0 && vehicle.x_inspection_status === "completed";
    },
  },
  dismantling: {
    label: "Dismantling",
    next: ["parts_listed", "inspected"],
    canTransition: (vehicle: any) => {
      // Must have completed inspection
      return vehicle.x_inspection_count > 0 && vehicle.x_inspection_status === "completed";
    },
  },
  parts_listed: {
    label: "Parts Listed",
    next: ["closed", "dismantling"],
    canTransition: () => true,
  },
  closed: {
    label: "Closed",
    next: [],
    canTransition: () => true,
  },
};

export async function loader({ params }: LoaderFunctionArgs) {
  const vehicleId = parseInt(params.id || "0");

  if (!vehicleId) {
    return json({ error: "Vehicle ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();
    const vehicle = await client.getVehicle(vehicleId);

    if (!vehicle) {
      return json({ error: "Vehicle not found" }, { status: 404 });
    }

    const currentStatus = vehicle.x_status || "arrived";
    const workflow = WORKFLOW[currentStatus as keyof typeof WORKFLOW];

    // Determine available transitions
    const availableTransitions = workflow.next.map((status) => {
      const targetWorkflow = WORKFLOW[status as keyof typeof WORKFLOW];
      return {
        status,
        label: targetWorkflow.label,
        allowed: targetWorkflow.canTransition(vehicle),
        reason: !targetWorkflow.canTransition(vehicle)
          ? getBlockReason(status, vehicle)
          : null,
      };
    });

    return json({
      vehicleId,
      currentStatus,
      currentLabel: workflow.label,
      inspectionCount: vehicle.x_inspection_count || 0,
      inspectionStatus: vehicle.x_inspection_status || "not_inspected",
      availableTransitions,
      workflow: Object.entries(WORKFLOW).map(([key, value]) => ({
        status: key,
        label: value.label,
        isCurrent: key === currentStatus,
      })),
    });

  } catch (error) {
    console.error("Vehicle status API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch status" },
      { status: 500 }
    );
  }
}

export async function action({ params, request }: ActionFunctionArgs) {
  if (request.method !== "PUT") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const vehicleId = parseInt(params.id || "0");

  if (!vehicleId) {
    return json({ error: "Vehicle ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();
    const { status: newStatus } = await request.json();

    if (!newStatus) {
      return json({ error: "status field required" }, { status: 400 });
    }

    // Validate the status value
    if (!WORKFLOW[newStatus as keyof typeof WORKFLOW]) {
      return json({ error: `Invalid status: ${newStatus}` }, { status: 400 });
    }

    // Get current vehicle
    const vehicle = await client.getVehicle(vehicleId);
    if (!vehicle) {
      return json({ error: "Vehicle not found" }, { status: 404 });
    }

    const currentStatus = vehicle.x_status || "arrived";
    const workflow = WORKFLOW[currentStatus as keyof typeof WORKFLOW];

    // Check if transition is allowed
    if (!workflow.next.includes(newStatus)) {
      return json({
        error: `Cannot transition from "${currentStatus}" to "${newStatus}"`,
        allowedTransitions: workflow.next,
      }, { status: 400 });
    }

    // Check if target status requirements are met
    const targetWorkflow = WORKFLOW[newStatus as keyof typeof WORKFLOW];
    if (!targetWorkflow.canTransition(vehicle)) {
      return json({
        error: getBlockReason(newStatus, vehicle),
      }, { status: 400 });
    }

    // Update the status
    await client.updateVehicle(vehicleId, { x_status: newStatus });
    const updatedVehicle = await client.getVehicle(vehicleId);

    return json({
      success: true,
      previousStatus: currentStatus,
      newStatus,
      vehicle: updatedVehicle,
    });

  } catch (error) {
    console.error("Vehicle status API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to update status" },
      { status: 500 }
    );
  }
}

function getBlockReason(status: string, vehicle: any): string {
  if (status === "dismantling" || status === "inspected") {
    if (!vehicle.x_inspection_count || vehicle.x_inspection_count === 0) {
      return "At least one inspection is required before this status";
    }
    if (vehicle.x_inspection_status !== "completed") {
      return "Inspection must be completed (overall condition must be set)";
    }
  }
  return "Transition not allowed";
}
