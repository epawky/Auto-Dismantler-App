/**
 * Odoo Fleet API Client
 *
 * Handles all Fleet module operations including:
 * - Donor vehicles (fleet.vehicle)
 * - Vehicle inspections (x_vehicle_inspection)
 * - Sequences and lookups
 */

export interface OdooConfig {
  url: string;
  db: string;
  username: string;
  apiKey: string;
}

export interface DonorVehicle {
  id?: number;
  name?: string;
  vin_sn?: string;
  license_plate?: string;
  model_id?: number | [number, string];
  state_id?: number | [number, string];
  // Custom fields - Identification
  x_donor_vehicle_id?: string;        // Auto-generated: MINI/2026/00001
  x_display_name?: string;
  x_stock_number?: string;
  // Custom fields - Vehicle specs
  x_year?: number;
  x_model?: string;
  x_trim?: string;                    // trim_code
  x_platform_code?: string;           // R50, R53, F56, etc.
  x_generation?: string;
  x_engine_code?: string;             // N14, N18, B48, etc.
  x_transmission_type?: string;
  x_body_style?: string;
  x_exterior_color?: string;
  x_interior_color?: string;
  // Custom fields - Acquisition
  x_arrival_date?: string;
  x_purchase_price?: number;
  x_vendor?: string;
  x_vehicle_source?: string;
  x_vehicle_source_details?: string;
  x_title_status?: string;
  x_mileage?: number;
  // Custom fields - Location
  x_yard_row?: string;
  x_yard_slot?: string;
  // Custom fields - Status
  x_status?: string;
  x_teardown_status?: string;         // teardown_state
  x_vehicle_condition?: string;
  x_parts_ready?: boolean;
  x_notes?: string;
  // Inspection workflow
  x_inspection_status?: string;       // inspection_complete status
  x_inspection_count?: number;
}

export interface VehicleInspection {
  id?: number;
  x_name?: string;
  x_vehicle_id?: number | [number, string];
  x_date?: string;
  x_inspector?: number | [number, string];
  // Basic condition
  x_overall_condition?: string;
  x_drivable?: boolean;
  x_airbags_deployed?: boolean;
  x_water_damage?: boolean;
  x_frame_damage?: boolean;
  x_fire_damage?: boolean;
  // Engine/drivetrain
  x_engine_runs?: boolean;
  x_engine_noise?: string;
  x_engine_condition?: string;
  x_turbo_present?: boolean;
  x_turbo_condition?: string;
  x_transmission_condition?: string;
  // Exterior
  x_hood_condition?: string;
  x_front_bumper_condition?: string;
  x_rear_bumper_condition?: string;
  x_fender_fl?: string;
  x_fender_fr?: string;
  x_door_fl?: string;
  x_door_fr?: string;
  x_door_rl?: string;
  x_door_rr?: string;
  x_quarter_rl?: string;
  x_quarter_rr?: string;
  x_roof?: string;
  x_trunk?: string;
  x_windshield?: string;
  x_rear_glass?: string;
  x_side_glass?: string;
  // Interior
  x_seat_fl?: string;
  x_seat_fr?: string;
  x_seat_rear?: string;
  x_dash?: string;
  x_steering_wheel?: string;
  x_center_console?: string;
  x_headliner?: string;
  x_carpet?: string;
  x_door_panels?: string;
  x_radio_present?: boolean;
  // Electronics
  x_ecu_present?: boolean;
  x_ecu_condition?: string;
  x_cluster?: string;
  x_infotainment?: string;
  x_hvac?: string;
  // Suspension/wheels
  x_suspension_fl?: string;
  x_suspension_fr?: string;
  x_suspension_rl?: string;
  x_suspension_rr?: string;
  x_wheel_fl?: string;
  x_wheel_fr?: string;
  x_wheel_rl?: string;
  x_wheel_rr?: string;
  x_tire_fl?: string;
  x_tire_fr?: string;
  x_tire_rl?: string;
  x_tire_rr?: string;
  // Notes
  x_notes?: string;
}

export interface FleetStage {
  id: number;
  name: string;
  sequence?: number;
  fold?: boolean;
}

export interface DismantlingPlan {
  id?: number;
  x_name?: string;                     // Plan name (auto-sequence: DIS/2026/00001)
  x_vehicle_id?: number | [number, string];  // → fleet.vehicle
  x_platform_code?: string;
  x_inspection_id?: number | [number, string];
  x_template_id?: number | [number, string];
  x_status?: 'draft' | 'in_progress' | 'completed' | 'cancelled';  // state
  x_created_date?: string;
  x_start_date?: string;
  x_end_date?: string;
  x_assigned_user_id?: number | [number, string];
  x_total_expected_value?: number;
  x_total_harvested_value?: number;
  x_items_total?: number;
  x_items_harvested?: number;
  x_items_pending?: number;
  x_notes?: string;
  // One2many to items (line_ids)
  x_item_ids?: number[] | DismantlingItem[];
}

export interface DismantlingItem {
  id?: number;
  // Core relations
  x_plan_id?: number | [number, string];           // → x_dismantle_plan
  x_vehicle_id?: number | [number, string];        // Related from plan → fleet.vehicle
  x_product_id?: number | [number, string];        // → product.template (part type)
  // Part identification
  x_part_code?: string;                            // Internal code (HOOD, TURBO, ECU)
  x_part_name?: string;                            // Display name
  x_part_category?: string;                        // Category (engine, exterior, interior, etc.)
  x_priority?: 'high' | 'medium' | 'low';
  x_sequence?: number;
  // Quantities (qty_planned typically 1 for unique used parts)
  x_qty_planned?: number;                          // Default 1
  x_qty_harvested?: number;
  // Condition grading
  x_expected_condition?: 'A' | 'B' | 'C' | 'D' | 'X';
  x_actual_condition?: 'A' | 'B' | 'C' | 'D' | 'X';
  // Values
  x_expected_value?: number;
  x_actual_value?: number;
  // Harvest workflow
  x_harvest_status?: 'pending' | 'harvested' | 'damaged' | 'skipped';
  x_harvest_date?: string;
  x_harvested_by?: number | [number, string];
  // Stock integration
  x_lot_id?: number | [number, string];            // → stock.lot (created on harvest)
  x_stock_move_id?: number | [number, string];     // → stock.move (inventory movement)
  // Legacy fields (keeping for compatibility)
  x_inventory_product_id?: number | [number, string];
  x_inventory_lot_id?: string;
  x_storage_location?: string;
  x_notes?: string;
}

export interface DismantlingTemplate {
  id?: number;
  x_name?: string;
  x_platform_code?: string;
  x_description?: string;
  x_active?: boolean;
}

export interface DismantlingTemplateItem {
  id?: number;
  x_template_id?: number | [number, string];
  x_part_category?: string;
  x_part_name?: string;
  x_priority?: 'high' | 'medium' | 'low';
  x_default_value?: number;
  x_sequence?: number;
  x_inspection_field?: string;
}

// Standard Odoo stock.lot with custom fields for harvested parts
// These fields should be created on stock.lot in Odoo:
//   x_source_vehicle_id: Many2one → fleet.vehicle
//   x_donor_id: Char (computed from vehicle)
//   x_condition_grade: Selection (A/B/C/D/X)
//   x_platform_code: Char
//   x_color_code: Char
//   x_bin_location: Char
//   x_saleable: Boolean
//   x_harvest_notes: Text
export interface StockLot {
  id?: number;
  name?: string; // Serial number
  product_id?: number | [number, string];
  product_uom_id?: number | [number, string];
  company_id?: number | [number, string];
  // Core traceability - donor link stored directly on lot
  x_source_vehicle_id?: number | [number, string];  // Many2one → fleet.vehicle
  x_donor_id?: string;                               // e.g., "MINI/2026/00001"
  x_vin?: string;                                    // VIN from source vehicle
  // Part identification
  x_platform_code?: string;                          // R50, R53, F56, etc.
  x_year?: number;
  x_color_code?: string;                             // Exterior color from donor
  // Condition & saleability
  x_condition_grade?: 'A' | 'B' | 'C' | 'D' | 'X';
  x_condition_notes?: string;
  x_saleable?: boolean;                              // Ready for sale?
  // Location
  x_bin_location?: string;                           // Physical bin/shelf location
  x_harvest_location_id?: number | [number, string]; // Stock location where stored
  // Workflow
  x_harvest_date?: string;
  x_harvested_by?: number | [number, string];
  x_harvest_notes?: string;
  // Back-link (optional, for reference)
  x_dismantle_item_id?: number | [number, string];
  // Legacy compatibility
  x_platform?: string;  // Alias for x_platform_code
  x_color?: string;     // Alias for x_color_code
  x_condition?: 'A' | 'B' | 'C' | 'D' | 'X'; // Alias for x_condition_grade
}

// Standard Odoo product.template with custom fields
export interface ProductTemplate {
  id?: number;
  name?: string;
  default_code?: string; // Internal reference
  list_price?: number;
  standard_price?: number; // Cost
  categ_id?: number | [number, string];
  tracking?: 'none' | 'lot' | 'serial';
  // Custom fields
  x_is_mini_part?: boolean;
  x_part_category?: string;
  x_platforms?: string; // Comma-separated compatible platforms
  x_oem_part_number?: string;
  x_interchange_numbers?: string;
}

// Standard Odoo stock.location
export interface StockLocation {
  id?: number;
  name?: string;
  complete_name?: string; // Full path
  location_id?: number | [number, string]; // Parent
  usage?: 'supplier' | 'view' | 'internal' | 'customer' | 'inventory' | 'production';
  active?: boolean;
}

// Stock move for inventory movements
export interface StockMove {
  id?: number;
  name?: string;
  product_id?: number | [number, string];
  product_uom_qty?: number;
  product_uom?: number | [number, string];
  location_id?: number | [number, string];      // Source location
  location_dest_id?: number | [number, string]; // Destination location
  state?: 'draft' | 'waiting' | 'confirmed' | 'assigned' | 'done' | 'cancel';
  origin?: string;                              // Reference document
  move_line_ids?: number[];
}

// Stock move line (for lot/serial tracking)
export interface StockMoveLine {
  id?: number;
  move_id?: number | [number, string];
  product_id?: number | [number, string];
  lot_id?: number | [number, string];
  lot_name?: string;
  quantity?: number;
  location_id?: number | [number, string];
  location_dest_id?: number | [number, string];
  state?: 'draft' | 'confirmed' | 'assigned' | 'done' | 'cancel';
}

/**
 * Harvest wizard data - what the tech sets when harvesting a part
 */
export interface HarvestWizardData {
  // Condition grading (A=Excellent, B=Good, C=Fair, D=Poor, X=Scrap)
  condition: 'A' | 'B' | 'C' | 'D' | 'X';
  // Physical bin/shelf location (e.g., "A-12-3", "Row5-Shelf2")
  bin_location?: string;
  // Is this part ready for sale?
  saleable?: boolean;
  // Tech notes about condition, defects, etc.
  notes?: string;
  // Override price (optional, defaults to expected value from plan)
  price?: number;
  // Specific stock location ID (optional, defaults to Harvested location)
  location_id?: number;
}

export class OdooFleetClient {
  private config: OdooConfig;
  private uid: number | null = null;

  constructor(config: OdooConfig) {
    this.config = config;
  }

  // ==================== Authentication ====================

  async authenticate(): Promise<number> {
    const response = await fetch(`${this.config.url}/xmlrpc/2/common`, {
      method: "POST",
      headers: { "Content-Type": "application/xml" },
      body: this.buildXmlRpcRequest("authenticate", [
        this.config.db,
        this.config.username,
        this.config.apiKey,
        {},
      ]),
    });

    const text = await response.text();
    const uid = this.parseXmlRpcInt(text);

    if (!uid) {
      throw new Error("Odoo authentication failed");
    }

    this.uid = uid;
    return uid;
  }

  private async ensureAuth(): Promise<void> {
    if (!this.uid) {
      await this.authenticate();
    }
  }

  // ==================== Generic Execute ====================

  async execute(model: string, method: string, args: any[], kwargs: any = {}): Promise<any> {
    await this.ensureAuth();

    const response = await fetch(`${this.config.url}/xmlrpc/2/object`, {
      method: "POST",
      headers: { "Content-Type": "application/xml" },
      body: this.buildXmlRpcRequest("execute_kw", [
        this.config.db,
        this.uid,
        this.config.apiKey,
        model,
        method,
        args,
        kwargs,
      ]),
    });

    const text = await response.text();
    return this.parseXmlRpcResponse(text);
  }

  // ==================== Donor Vehicles ====================

  /**
   * List all donor vehicles
   */
  async getVehicles(options: {
    limit?: number;
    offset?: number;
    domain?: any[];
    fields?: string[];
  } = {}): Promise<DonorVehicle[]> {
    const {
      limit = 100,
      offset = 0,
      domain = [],
      fields = [
        "id", "name", "vin_sn", "license_plate", "model_id", "state_id",
        "x_donor_vehicle_id", "x_display_name", "x_stock_number",
        "x_year", "x_model", "x_trim", "x_platform_code", "x_generation",
        "x_engine_code", "x_transmission_type", "x_body_style",
        "x_exterior_color", "x_interior_color", "x_arrival_date",
        "x_purchase_price", "x_vendor", "x_vehicle_source", "x_vehicle_source_details",
        "x_title_status", "x_mileage", "x_yard_row", "x_yard_slot",
        "x_status", "x_teardown_status", "x_vehicle_condition", "x_parts_ready", "x_notes",
        "x_inspection_status", "x_inspection_count",
      ],
    } = options;

    return await this.execute("fleet.vehicle", "search_read", [domain], { fields, limit, offset });
  }

  /**
   * Get a single vehicle by ID
   */
  async getVehicle(id: number): Promise<DonorVehicle | null> {
    const vehicles = await this.getVehicles({ domain: [["id", "=", id]], limit: 1 });
    return vehicles?.[0] || null;
  }

  /**
   * Get vehicle by donor ID (e.g., "MINI/2026/00001")
   */
  async getVehicleByDonorId(donorId: string): Promise<DonorVehicle | null> {
    const vehicles = await this.getVehicles({
      domain: [["x_donor_vehicle_id", "=", donorId]],
      limit: 1,
    });
    return vehicles?.[0] || null;
  }

  /**
   * Get vehicle by VIN
   */
  async getVehicleByVin(vin: string): Promise<DonorVehicle | null> {
    const vehicles = await this.getVehicles({
      domain: [["vin_sn", "=", vin]],
      limit: 1,
    });
    return vehicles?.[0] || null;
  }

  /**
   * Create a new donor vehicle
   */
  async createVehicle(data: Partial<DonorVehicle>): Promise<number> {
    // Ensure model_id is set - required by Odoo's fleet module
    if (!data.model_id) {
      // Look up MINI Cooper model or use fallback
      try {
        const models = await this.execute("fleet.vehicle.model", "search_read",
          [[["name", "ilike", "Mini"]]],
          { fields: ["id"], limit: 1 }
        );
        if (models?.length > 0) {
          data.model_id = models[0].id;
        } else {
          // Fallback to ID 2 (MINI Cooper in this Odoo instance)
          data.model_id = 2;
        }
      } catch {
        // Fallback if lookup fails
        data.model_id = 2;
      }
    }
    // The automation will auto-assign x_donor_vehicle_id
    return await this.execute("fleet.vehicle", "create", [data]);
  }

  /**
   * Update a donor vehicle
   */
  async updateVehicle(id: number, data: Partial<DonorVehicle>): Promise<boolean> {
    return await this.execute("fleet.vehicle", "write", [[id], data]);
  }

  /**
   * Delete a donor vehicle
   */
  async deleteVehicle(id: number): Promise<boolean> {
    return await this.execute("fleet.vehicle", "unlink", [[id]]);
  }

  /**
   * Get next donor vehicle ID from sequence
   */
  async getNextDonorId(): Promise<string> {
    return await this.execute("ir.sequence", "next_by_code", ["donor.vehicle"]);
  }

  // ==================== Vehicle Stages ====================

  /**
   * Get all vehicle stages
   */
  async getStages(): Promise<FleetStage[]> {
    return await this.execute("fleet.vehicle.state", "search_read", [[]], {
      fields: ["id", "name", "sequence", "fold"],
      order: "sequence",
    });
  }

  /**
   * Update vehicle stage
   */
  async updateVehicleStage(vehicleId: number, stageId: number): Promise<boolean> {
    return await this.execute("fleet.vehicle", "write", [[vehicleId], { state_id: stageId }]);
  }

  // ==================== Vehicle Inspections ====================

  /**
   * List inspections
   */
  async getInspections(options: {
    vehicleId?: number;
    limit?: number;
    offset?: number;
  } = {}): Promise<VehicleInspection[]> {
    const { vehicleId, limit = 100, offset = 0 } = options;
    const domain = vehicleId ? [["x_vehicle_id", "=", vehicleId]] : [];

    return await this.execute("x_vehicle_inspection", "search_read", [domain], {
      fields: [
        "id", "x_name", "x_vehicle_id", "x_date", "x_inspector",
        "x_overall_condition", "x_drivable", "x_airbags_deployed",
        "x_water_damage", "x_frame_damage", "x_fire_damage",
        "x_engine_runs", "x_engine_noise", "x_engine_condition",
        "x_turbo_present", "x_turbo_condition", "x_transmission_condition",
        "x_hood_condition", "x_front_bumper_condition", "x_rear_bumper_condition",
        "x_fender_fl", "x_fender_fr", "x_door_fl", "x_door_fr",
        "x_door_rl", "x_door_rr", "x_quarter_rl", "x_quarter_rr",
        "x_roof", "x_trunk", "x_windshield", "x_rear_glass", "x_side_glass",
        "x_seat_fl", "x_seat_fr", "x_seat_rear", "x_dash",
        "x_steering_wheel", "x_center_console", "x_headliner",
        "x_carpet", "x_door_panels", "x_radio_present",
        "x_ecu_present", "x_ecu_condition", "x_cluster", "x_infotainment", "x_hvac",
        "x_suspension_fl", "x_suspension_fr", "x_suspension_rl", "x_suspension_rr",
        "x_wheel_fl", "x_wheel_fr", "x_wheel_rl", "x_wheel_rr",
        "x_tire_fl", "x_tire_fr", "x_tire_rl", "x_tire_rr",
        "x_notes",
      ],
      limit,
      offset,
      order: "x_date desc",
    });
  }

  /**
   * Get a single inspection by ID
   */
  async getInspection(id: number): Promise<VehicleInspection | null> {
    const inspections = await this.execute("x_vehicle_inspection", "search_read", [[["id", "=", id]]], {
      limit: 1,
    });
    return inspections?.[0] || null;
  }

  /**
   * Create a new inspection
   */
  async createInspection(data: Partial<VehicleInspection>): Promise<number> {
    // Auto-set date if not provided
    if (!data.x_date) {
      data.x_date = new Date().toISOString().split("T")[0];
    }
    return await this.execute("x_vehicle_inspection", "create", [data]);
  }

  /**
   * Update an inspection
   */
  async updateInspection(id: number, data: Partial<VehicleInspection>): Promise<boolean> {
    return await this.execute("x_vehicle_inspection", "write", [[id], data]);
  }

  /**
   * Delete an inspection
   */
  async deleteInspection(id: number): Promise<boolean> {
    return await this.execute("x_vehicle_inspection", "unlink", [[id]]);
  }

  // ==================== Dismantling Plans ====================

  /**
   * List dismantling plans
   */
  async getPlans(options: {
    vehicleId?: number;
    status?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<DismantlingPlan[]> {
    const { vehicleId, status, limit = 100, offset = 0 } = options;
    const domain: any[] = [];

    if (vehicleId) domain.push(["x_vehicle_id", "=", vehicleId]);
    if (status) domain.push(["x_status", "=", status]);

    return await this.execute("x_dismantle_plan", "search_read", [domain], {
      fields: [
        "id", "x_name", "x_vehicle_id", "x_platform_code", "x_inspection_id",
        "x_template_id", "x_status", "x_created_date", "x_start_date", "x_end_date",
        "x_assigned_user_id", "x_total_expected_value", "x_total_harvested_value",
        "x_items_total", "x_items_harvested", "x_items_pending", "x_notes",
      ],
      limit,
      offset,
      order: "x_created_date desc",
    });
  }

  /**
   * Get a single plan by ID
   */
  async getPlan(id: number): Promise<DismantlingPlan | null> {
    const plans = await this.execute("x_dismantle_plan", "search_read", [[["id", "=", id]]], {
      limit: 1,
    });
    return plans?.[0] || null;
  }

  /**
   * Create a dismantling plan
   */
  async createPlan(data: Partial<DismantlingPlan>): Promise<number> {
    // Get next sequence if not provided
    if (!data.x_name) {
      data.x_name = await this.execute("ir.sequence", "next_by_code", ["dismantle.plan"]);
    }
    if (!data.x_created_date) {
      data.x_created_date = new Date().toISOString().split("T")[0];
    }
    if (!data.x_status) {
      data.x_status = "draft";
    }
    return await this.execute("x_dismantle_plan", "create", [data]);
  }

  /**
   * Update a dismantling plan
   */
  async updatePlan(id: number, data: Partial<DismantlingPlan>): Promise<boolean> {
    return await this.execute("x_dismantle_plan", "write", [[id], data]);
  }

  /**
   * Delete a dismantling plan
   */
  async deletePlan(id: number): Promise<boolean> {
    return await this.execute("x_dismantle_plan", "unlink", [[id]]);
  }

  // ==================== Dismantling Items ====================

  /**
   * List dismantling items
   */
  async getItems(options: {
    planId?: number;
    status?: string;
    category?: string;
    priority?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<DismantlingItem[]> {
    const { planId, status, category, priority, limit = 500, offset = 0 } = options;
    const domain: any[] = [];

    if (planId) domain.push(["x_plan_id", "=", planId]);
    if (status) domain.push(["x_harvest_status", "=", status]);
    if (category) domain.push(["x_part_category", "=", category]);
    if (priority) domain.push(["x_priority", "=", priority]);

    return await this.execute("x_dismantle_item", "search_read", [domain], {
      fields: [
        "id", "x_plan_id", "x_vehicle_id", "x_product_id",
        "x_part_code", "x_part_name", "x_part_category", "x_priority", "x_sequence",
        "x_qty_planned", "x_qty_harvested",
        "x_expected_condition", "x_actual_condition", "x_expected_value", "x_actual_value",
        "x_harvest_status", "x_harvest_date", "x_harvested_by",
        "x_lot_id", "x_stock_move_id",
        "x_inventory_product_id", "x_inventory_lot_id", "x_storage_location",
        "x_notes",
      ],
      limit,
      offset,
      order: "x_sequence, x_priority",
    });
  }

  /**
   * Get a single item by ID
   */
  async getItem(id: number): Promise<DismantlingItem | null> {
    const items = await this.execute("x_dismantle_item", "search_read", [[["id", "=", id]]], {
      limit: 1,
    });
    return items?.[0] || null;
  }

  /**
   * Create a dismantling item
   */
  async createItem(data: Partial<DismantlingItem>): Promise<number> {
    if (!data.x_harvest_status) {
      data.x_harvest_status = "pending";
    }
    return await this.execute("x_dismantle_item", "create", [data]);
  }

  /**
   * Update a dismantling item
   */
  async updateItem(id: number, data: Partial<DismantlingItem>): Promise<boolean> {
    return await this.execute("x_dismantle_item", "write", [[id], data]);
  }

  /**
   * Delete a dismantling item
   */
  async deleteItem(id: number): Promise<boolean> {
    return await this.execute("x_dismantle_item", "unlink", [[id]]);
  }

  /**
   * Mark item as harvested
   */
  async harvestItem(id: number, data: {
    actual_condition?: 'A' | 'B' | 'C' | 'X';
    actual_value?: number;
    storage_location?: string;
    notes?: string;
  } = {}): Promise<boolean> {
    return await this.execute("x_dismantle_item", "write", [[id], {
      x_harvest_status: "harvested",
      x_harvest_date: new Date().toISOString(),
      x_actual_condition: data.actual_condition,
      x_actual_value: data.actual_value,
      x_storage_location: data.storage_location,
      x_notes: data.notes,
    }]);
  }

  // ==================== Dismantling Templates ====================

  /**
   * List templates
   */
  async getTemplates(options: {
    activeOnly?: boolean;
    limit?: number;
  } = {}): Promise<DismantlingTemplate[]> {
    const { activeOnly = true, limit = 100 } = options;
    const domain = activeOnly ? [["x_active", "=", true]] : [];

    return await this.execute("x_dismantle_template", "search_read", [domain], {
      fields: ["id", "x_name", "x_platform_code", "x_description", "x_active"],
      limit,
      order: "x_name",
    });
  }

  /**
   * Get template items
   */
  async getTemplateItems(templateId: number): Promise<DismantlingTemplateItem[]> {
    return await this.execute("x_dismantle_template_item", "search_read", [
      [["x_template_id", "=", templateId]]
    ], {
      fields: [
        "id", "x_template_id", "x_part_category", "x_part_name",
        "x_priority", "x_default_value", "x_sequence", "x_inspection_field",
      ],
      order: "x_sequence",
    });
  }

  /**
   * Generate plan from template
   */
  async generatePlanFromTemplate(vehicleId: number, templateId: number): Promise<number> {
    // Get template and items
    const templates = await this.execute("x_dismantle_template", "search_read", [
      [["id", "=", templateId]]
    ], { limit: 1 });

    if (!templates?.length) {
      throw new Error("Template not found");
    }

    const templateItems = await this.getTemplateItems(templateId);

    // Get vehicle info
    const vehicle = await this.getVehicle(vehicleId);
    if (!vehicle) {
      throw new Error("Vehicle not found");
    }

    // Create plan
    const planId = await this.createPlan({
      x_vehicle_id: vehicleId,
      x_template_id: templateId,
      x_platform_code: vehicle.x_platform_code,
      x_status: "draft",
      x_items_total: templateItems.length,
      x_items_pending: templateItems.length,
      x_items_harvested: 0,
    });

    // Create items from template
    let totalValue = 0;
    for (const tmplItem of templateItems) {
      await this.createItem({
        x_plan_id: planId,
        x_part_category: tmplItem.x_part_category,
        x_part_name: tmplItem.x_part_name,
        x_priority: tmplItem.x_priority,
        x_expected_value: tmplItem.x_default_value,
        x_sequence: tmplItem.x_sequence,
        x_harvest_status: "pending",
      });
      totalValue += tmplItem.x_default_value || 0;
    }

    // Update plan with total value
    await this.updatePlan(planId, {
      x_total_expected_value: totalValue,
    });

    return planId;
  }

  // ==================== Stock Lots (Harvested Parts) ====================

  /**
   * List stock lots (serial/lot numbers for harvested parts)
   */
  async getStockLots(options: {
    vehicleId?: number;
    productId?: number;
    condition?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<StockLot[]> {
    const { vehicleId, productId, condition, limit = 500, offset = 0 } = options;
    const domain: any[] = [];

    if (vehicleId) domain.push(["x_source_vehicle_id", "=", vehicleId]);
    if (productId) domain.push(["product_id", "=", productId]);
    if (condition) domain.push(["x_condition", "=", condition]);

    return await this.execute("stock.lot", "search_read", [domain], {
      fields: [
        "id", "name", "product_id", "company_id",
        "x_source_vehicle_id", "x_donor_id", "x_dismantle_item_id",
        "x_platform", "x_year", "x_color",
        "x_condition", "x_condition_notes",
        "x_harvest_date", "x_harvested_by",
      ],
      limit,
      offset,
      order: "x_harvest_date desc",
    });
  }

  /**
   * Get a single stock lot by ID
   */
  async getStockLot(id: number): Promise<StockLot | null> {
    const lots = await this.execute("stock.lot", "search_read", [[["id", "=", id]]], {
      limit: 1,
    });
    return lots?.[0] || null;
  }

  /**
   * Get stock lot by serial number (name)
   */
  async getStockLotBySerial(serial: string): Promise<StockLot | null> {
    const lots = await this.execute("stock.lot", "search_read", [
      [["name", "=", serial]]
    ], { limit: 1 });
    return lots?.[0] || null;
  }

  /**
   * Create a stock lot (for harvested part)
   */
  async createStockLot(data: Partial<StockLot>): Promise<number> {
    if (!data.x_harvest_date) {
      data.x_harvest_date = new Date().toISOString().split("T")[0];
    }
    return await this.execute("stock.lot", "create", [data]);
  }

  /**
   * Update a stock lot
   */
  async updateStockLot(id: number, data: Partial<StockLot>): Promise<boolean> {
    return await this.execute("stock.lot", "write", [[id], data]);
  }

  /**
   * Generate serial number for a part
   * Format: MINI-YEAR-DONORSEQ-PARTCODE-SEQ
   * Example: MINI-2026-00014-HOOD-01
   */
  generateSerial(donorId: string, partName: string, sequence: number): string {
    // Convert donor ID: MINI/2026/00014 -> MINI-2026-00014
    const donorParts = donorId.replace(/\//g, '-');
    // Generate part code (alphanumeric, uppercase, max 8 chars)
    const partCode = partName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    // Format sequence as 2-digit
    const seq = String(sequence).padStart(2, '0');
    return `${donorParts}-${partCode}-${seq}`;
  }

  /**
   * Harvest a dismantle item - the complete production workflow:
   *
   * 1. Validate the donor vehicle
   * 2. Resolve the destination stock location (WH/Stock/Harvested)
   * 3. Resolve the correct product.product (e.g., "Hood - R56")
   * 4. Create a unique lot/serial record via ir.sequence
   * 5. Create inventory via stock.move with correct UoM
   * 6. Store donor link on the lot (full traceability)
   * 7. Link the created lot/move back to the dismantle line
   * 8. Mark the line harvested and update plan counts
   */
  async harvestDismantleItem(itemId: number, data: Partial<HarvestWizardData> = {}): Promise<{
    lot: StockLot;
    item: DismantlingItem;
    move?: StockMove;
  }> {
    // ========== Step 1: Validate the donor vehicle ==========
    const item = await this.getItem(itemId);
    if (!item) throw new Error("Dismantle item not found");

    if (item.x_harvest_status === 'harvested') {
      throw new Error("Item already harvested");
    }

    const planId = Array.isArray(item.x_plan_id) ? item.x_plan_id[0] : item.x_plan_id;
    const plan = await this.getPlan(planId as number);
    if (!plan) throw new Error("Plan not found");

    const vehicleId = Array.isArray(plan.x_vehicle_id) ? plan.x_vehicle_id[0] : plan.x_vehicle_id;
    const vehicle = await this.getVehicle(vehicleId as number);
    if (!vehicle) throw new Error("Donor vehicle not found");

    // ========== Step 2: Resolve destination stock location ==========
    // Use dedicated "Harvested" location by default
    let destinationLocationId = data.location_id;

    if (!destinationLocationId) {
      try {
        // Get or create the dedicated Harvested location (WH/Stock/Harvested)
        destinationLocationId = await this.getOrCreateHarvestedLocation();
      } catch {
        // Fallback: find any suitable internal location
        const internalLocations = await this.getStockLocations({ usage: 'internal' });
        const partsStock = internalLocations.find(loc =>
          loc.name?.toLowerCase().includes('parts') ||
          loc.name?.toLowerCase().includes('harvested')
        );
        destinationLocationId = partsStock?.id || internalLocations[0]?.id;
      }

      if (!destinationLocationId) {
        throw new Error("No stock location found for harvested parts");
      }
    }

    // ========== Step 3: Resolve the correct product.product ==========
    // One normal stocked product per part type (e.g., "Hood - R56")
    const partName = item.x_part_name || 'Unknown Part';
    const platformCode = vehicle.x_platform_code || '';
    const productName = platformCode ? `${partName} - ${platformCode}` : partName;

    const productId = await this.findOrCreateProduct(productName, {
      category: item.x_part_category,
      platform: platformCode,
      price: data.price || item.x_expected_value,
    });

    // Get product.product ID (not template) for stock operations
    const productProductId = await this.getProductProductId(productId);

    // ========== Step 4: Create unique lot/serial via ir.sequence ==========
    // Use Odoo's ir.sequence for proper sequence-backed serial generation
    let serial: string;
    try {
      serial = await this.execute("ir.sequence", "next_by_code", ["stock.lot.serial"]);
      if (!serial) {
        // Fallback: generate using our format if sequence doesn't exist
        serial = this.generateSerial(
          vehicle.x_donor_vehicle_id || 'UNKNOWN',
          item.x_part_name || 'PART',
          Date.now() % 10000
        );
      }
    } catch {
      // Sequence doesn't exist, use our format
      serial = this.generateSerial(
        vehicle.x_donor_vehicle_id || 'UNKNOWN',
        item.x_part_name || 'PART',
        Date.now() % 10000
      );
    }

    // Determine condition - wizard input > expected > default
    const conditionGrade = data.condition ||
      (item.x_expected_condition as 'A' | 'B' | 'C' | 'D' | 'X') ||
      'B';

    // Create stock.lot with full donor traceability
    // All donor info stored directly on lot for complete lineage
    const lotId = await this.createStockLot({
      name: serial,
      product_id: productProductId,
      // Core traceability - donor link on lot
      x_source_vehicle_id: vehicle.id,
      x_donor_id: vehicle.x_donor_vehicle_id,
      x_vin: vehicle.vin_sn,
      // Part identification from donor
      x_platform_code: platformCode,
      x_year: vehicle.x_year,
      x_color_code: vehicle.x_exterior_color,
      // Condition & saleability from wizard
      x_condition_grade: conditionGrade,
      x_condition_notes: data.notes,
      x_saleable: data.saleable ?? (conditionGrade !== 'X'),
      // Location from wizard
      x_bin_location: data.bin_location,
      x_harvest_location_id: destinationLocationId,
      // Workflow
      x_harvest_date: new Date().toISOString().split("T")[0],
      x_harvest_notes: data.notes,
      // Back-link to dismantle item
      x_dismantle_item_id: itemId,
      // Legacy field aliases for compatibility
      x_platform: platformCode,
      x_color: vehicle.x_exterior_color,
      x_condition: conditionGrade,
    });

    // ========== Step 5: Create inventory via stock.move ==========
    // Get production/virtual location as source (inventory adjustment source)
    const virtualLocations = await this.getStockLocations({ usage: 'production' });
    let sourceLocationId = virtualLocations[0]?.id;

    if (!sourceLocationId) {
      // Fallback to inventory loss location
      const invLocations = await this.getStockLocations({ usage: 'inventory' });
      sourceLocationId = invLocations[0]?.id;
    }

    let moveId: number | undefined;

    if (sourceLocationId) {
      try {
        // Get the product's correct UoM (not just assuming Units)
        const productUomId = await this.getProductUomId(productProductId);

        // Create stock.move to receive the part into inventory
        moveId = await this.execute("stock.move", "create", [{
          name: `Harvest: ${productName} from ${vehicle.x_donor_vehicle_id || vehicle.name}`,
          product_id: productProductId,
          product_uom_qty: 1,
          product_uom: productUomId,  // Use product's actual UoM
          location_id: sourceLocationId,
          location_dest_id: destinationLocationId,
          origin: plan.x_name || `DIS-${planId}`,
          state: 'draft',
        }]);

        // Create stock.move.line with the lot
        await this.execute("stock.move.line", "create", [{
          move_id: moveId,
          product_id: productProductId,
          lot_id: lotId,
          quantity: 1,
          location_id: sourceLocationId,
          location_dest_id: destinationLocationId,
        }]);

        // Confirm and validate the move to put it into stock
        await this.execute("stock.move", "action_confirm", [[moveId]]);
        await this.execute("stock.move", "action_assign", [[moveId]]);

        // Force assign and validate for immediate availability
        try {
          await this.execute("stock.move", "button_validate", [[moveId]]);
        } catch {
          // button_validate might not exist, try _action_done
          try {
            await this.execute("stock.move", "_action_done", [[moveId]]);
          } catch {
            // If direct validation fails, set state manually
            await this.execute("stock.move", "write", [[moveId], { state: 'done' }]);
          }
        }
      } catch (moveError) {
        console.error("Stock move creation failed:", moveError);
        // Continue without move - lot is still created for traceability
      }
    }

    // ========== Step 6: Link the created lot/move back to the dismantle line ==========
    const destinationLocation = await this.getStockLocation(destinationLocationId);

    // Build storage location string: "WH/Stock/Harvested (Bin: A-12-3)"
    let storageLocationStr = destinationLocation?.complete_name || destinationLocation?.name || 'Unknown';
    if (data.bin_location) {
      storageLocationStr += ` (Bin: ${data.bin_location})`;
    }

    await this.updateItem(itemId, {
      x_harvest_status: 'harvested',
      x_harvest_date: new Date().toISOString(),
      x_actual_condition: conditionGrade,
      x_actual_value: data.price || item.x_expected_value,
      x_storage_location: storageLocationStr,
      x_lot_id: lotId,
      x_stock_move_id: moveId,
      x_inventory_product_id: productId,
      x_inventory_lot_id: serial,
      x_notes: data.notes || item.x_notes,
    });

    // ========== Step 7: Mark the line harvested - update plan counts ==========
    await this.updatePlanHarvestCounts(planId as number);

    // Return results
    const lot = await this.getStockLot(lotId);
    const updatedItem = await this.getItem(itemId);
    const move = moveId ? (await this.getStockMove(moveId)) ?? undefined : undefined;

    return { lot: lot!, item: updatedItem!, move };
  }

  /**
   * Get product.product ID from product.template ID
   * In Odoo, stock operations need product.product, not product.template
   */
  async getProductProductId(templateId: number): Promise<number> {
    const products = await this.execute("product.product", "search_read", [
      [["product_tmpl_id", "=", templateId]]
    ], { fields: ["id"], limit: 1 });

    if (products?.length > 0) {
      return products[0].id;
    }

    // If no variant exists, this shouldn't happen for properly created products
    throw new Error(`No product.product found for template ${templateId}`);
  }

  /**
   * Get a stock move by ID
   */
  async getStockMove(id: number): Promise<StockMove | null> {
    const moves = await this.execute("stock.move", "search_read", [[["id", "=", id]]], {
      fields: ["id", "name", "product_id", "product_uom_qty", "location_id", "location_dest_id", "state", "origin"],
      limit: 1,
    });
    return moves?.[0] || null;
  }

  /**
   * Update plan harvest counts after harvesting an item
   */
  async updatePlanHarvestCounts(planId: number): Promise<void> {
    const items = await this.getItems({ planId });
    const harvested = items.filter(i => i.x_harvest_status === 'harvested').length;
    const pending = items.filter(i => i.x_harvest_status === 'pending').length;
    const totalValue = items
      .filter(i => i.x_harvest_status === 'harvested')
      .reduce((sum, i) => sum + (i.x_actual_value || i.x_expected_value || 0), 0);

    await this.updatePlan(planId, {
      x_items_harvested: harvested,
      x_items_pending: pending,
      x_total_harvested_value: totalValue,
      // Update status if all items harvested
      ...(pending === 0 && harvested > 0 ? { x_status: 'completed' } : {}),
    });
  }

  /**
   * Get or create the dedicated "Harvested" stock location
   * Creates WH/Stock/Harvested if it doesn't exist
   */
  async getOrCreateHarvestedLocation(): Promise<number> {
    // First, try to find existing Harvested location
    const existing = await this.execute("stock.location", "search_read", [
      [["name", "=", "Harvested"], ["usage", "=", "internal"]]
    ], { fields: ["id", "complete_name"], limit: 1 });

    if (existing?.length > 0) {
      return existing[0].id;
    }

    // Find the parent Stock location (typically WH/Stock)
    const stockLocations = await this.execute("stock.location", "search_read", [
      [["name", "=", "Stock"], ["usage", "=", "internal"]]
    ], { fields: ["id", "complete_name"], limit: 1 });

    let parentId: number | undefined;
    if (stockLocations?.length > 0) {
      parentId = stockLocations[0].id;
    } else {
      // Fallback: find any internal location to use as parent
      const anyInternal = await this.getStockLocations({ usage: 'internal', limit: 1 });
      parentId = anyInternal[0]?.id;
    }

    if (!parentId) {
      throw new Error("No parent stock location found to create Harvested location");
    }

    // Create the Harvested location
    const locationId = await this.execute("stock.location", "create", [{
      name: "Harvested",
      usage: "internal",
      location_id: parentId,
      active: true,
    }]);

    return locationId;
  }

  /**
   * Get the product's UoM (Unit of Measure) ID
   * Returns the product's uom_id, defaulting to Units (1) if not found
   */
  async getProductUomId(productId: number): Promise<number> {
    const products = await this.execute("product.product", "search_read", [
      [["id", "=", productId]]
    ], { fields: ["uom_id"], limit: 1 });

    if (products?.length > 0 && products[0].uom_id) {
      const uomId = Array.isArray(products[0].uom_id)
        ? products[0].uom_id[0]
        : products[0].uom_id;
      return uomId;
    }

    // Default to Units (typically ID 1 in Odoo)
    return 1;
  }

  // ==================== Product Templates ====================

  /**
   * List MINI parts products
   */
  async getProducts(options: {
    miniPartsOnly?: boolean;
    category?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<ProductTemplate[]> {
    const { miniPartsOnly = true, category, limit = 500, offset = 0 } = options;
    const domain: any[] = [];

    if (miniPartsOnly) domain.push(["x_is_mini_part", "=", true]);
    if (category) domain.push(["x_part_category", "=", category]);

    return await this.execute("product.template", "search_read", [domain], {
      fields: [
        "id", "name", "default_code", "list_price", "standard_price",
        "categ_id", "tracking",
        "x_is_mini_part", "x_part_category", "x_platforms",
        "x_oem_part_number", "x_interchange_numbers",
      ],
      limit,
      offset,
      order: "name",
    });
  }

  /**
   * Get a single product by ID
   */
  async getProduct(id: number): Promise<ProductTemplate | null> {
    const products = await this.execute("product.template", "search_read", [[["id", "=", id]]], {
      limit: 1,
    });
    return products?.[0] || null;
  }

  /**
   * Find product by name or create if not exists
   *
   * For salvage parts, we use:
   * - One normal stocked product per part type (e.g., "Hood - R56")
   * - tracking = 'serial' (By Unique Serial Number)
   * - One stock.lot per actual harvested unit
   *
   * This means:
   * - product = what the thing is
   * - serial/lot = the specific used unit from a specific donor
   */
  async findOrCreateProduct(name: string, options: {
    category?: string;
    platform?: string;
    price?: number;
  } = {}): Promise<number> {
    // Try to find existing product by exact name
    const existing = await this.execute("product.template", "search_read", [
      [["name", "=", name], ["x_is_mini_part", "=", true]]
    ], { fields: ["id", "tracking"], limit: 1 });

    if (existing?.length > 0) {
      // Ensure tracking is set to serial if not already
      if (existing[0].tracking !== 'serial') {
        await this.execute("product.template", "write", [[existing[0].id], {
          tracking: 'serial',
        }]);
      }
      return existing[0].id;
    }

    // Create new product with serial tracking
    // Storable product with unique serial number tracking
    return await this.execute("product.template", "create", [{
      name: name,
      tracking: 'serial',          // By Unique Serial Number
      detailed_type: 'product',    // Storable product (not consumable/service)
      x_is_mini_part: true,
      x_part_category: options.category,
      x_platforms: options.platform,
      list_price: options.price || 0,
      standard_price: options.price || 0,
    }]);
  }

  /**
   * Create a product
   */
  async createProduct(data: Partial<ProductTemplate>): Promise<number> {
    // Ensure tracking is set to serial for inventory parts
    if (!data.tracking) {
      data.tracking = 'serial';
    }
    if (data.x_is_mini_part === undefined) {
      data.x_is_mini_part = true;
    }
    return await this.execute("product.template", "create", [data]);
  }

  /**
   * Update a product
   */
  async updateProduct(id: number, data: Partial<ProductTemplate>): Promise<boolean> {
    return await this.execute("product.template", "write", [[id], data]);
  }

  // ==================== Stock Locations ====================

  /**
   * Get stock locations
   */
  async getStockLocations(options: {
    usage?: 'internal' | 'view' | 'supplier' | 'customer' | 'inventory' | 'production';
    parentId?: number;
    activeOnly?: boolean;
    limit?: number;
  } = {}): Promise<StockLocation[]> {
    const { usage, parentId, activeOnly = true, limit = 200 } = options;
    const domain: any[] = [];

    if (usage) domain.push(["usage", "=", usage]);
    if (parentId !== undefined) domain.push(["location_id", "=", parentId]);
    if (activeOnly) domain.push(["active", "=", true]);

    return await this.execute("stock.location", "search_read", [domain], {
      fields: ["id", "name", "complete_name", "location_id", "usage", "active"],
      limit,
      order: "complete_name",
    });
  }

  /**
   * Get a single location by ID
   */
  async getStockLocation(id: number): Promise<StockLocation | null> {
    const locations = await this.execute("stock.location", "search_read", [[["id", "=", id]]], {
      limit: 1,
    });
    return locations?.[0] || null;
  }

  /**
   * Find internal stock locations (for warehouse)
   */
  async getWarehouseLocations(): Promise<StockLocation[]> {
    return await this.getStockLocations({ usage: 'internal' });
  }

  // ==================== Lookups ====================

  /**
   * Get vehicle models (Mini Cooper, Cooper S, etc.)
   */
  async getVehicleModels(): Promise<Array<{ id: number; name: string; brand_id: [number, string] }>> {
    return await this.execute("fleet.vehicle.model", "search_read", [[]], {
      fields: ["id", "name", "brand_id"],
    });
  }

  /**
   * Get vehicle brands
   */
  async getVehicleBrands(): Promise<Array<{ id: number; name: string }>> {
    return await this.execute("fleet.vehicle.model.brand", "search_read", [[]], {
      fields: ["id", "name"],
    });
  }

  /**
   * Get users (for inspector selection)
   */
  async getUsers(): Promise<Array<{ id: number; name: string }>> {
    return await this.execute("res.users", "search_read", [[["active", "=", true]]], {
      fields: ["id", "name"],
    });
  }

  // ==================== XML-RPC Helpers ====================

  private buildXmlRpcRequest(method: string, params: any[]): string {
    const paramXml = params.map((p) => this.valueToXml(p)).join("");
    return `<?xml version="1.0"?>
<methodCall>
  <methodName>${method}</methodName>
  <params>${paramXml}</params>
</methodCall>`;
  }

  private valueToXml(value: any): string {
    if (value === null || value === undefined) {
      return "<param><value><boolean>0</boolean></value></param>";
    }
    if (typeof value === "string") {
      return `<param><value><string>${this.escapeXml(value)}</string></value></param>`;
    }
    if (typeof value === "number") {
      if (Number.isInteger(value)) {
        return `<param><value><int>${value}</int></value></param>`;
      }
      return `<param><value><double>${value}</double></param>`;
    }
    if (typeof value === "boolean") {
      return `<param><value><boolean>${value ? 1 : 0}</boolean></value></param>`;
    }
    if (Array.isArray(value)) {
      const items = value.map((v) => `<value>${this.valueToXmlInner(v)}</value>`).join("");
      return `<param><value><array><data>${items}</data></array></value></param>`;
    }
    if (typeof value === "object") {
      const members = Object.entries(value)
        .map(([k, v]) => `<member><name>${k}</name><value>${this.valueToXmlInner(v)}</value></member>`)
        .join("");
      return `<param><value><struct>${members}</struct></value></param>`;
    }
    return `<param><value><string>${value}</string></value></param>`;
  }

  private valueToXmlInner(value: any): string {
    if (value === null || value === undefined) {
      return "<boolean>0</boolean>";
    }
    if (typeof value === "string") {
      return `<string>${this.escapeXml(value)}</string>`;
    }
    if (typeof value === "number") {
      return Number.isInteger(value) ? `<int>${value}</int>` : `<double>${value}</double>`;
    }
    if (typeof value === "boolean") {
      return `<boolean>${value ? 1 : 0}</boolean>`;
    }
    if (Array.isArray(value)) {
      const items = value.map((v) => `<value>${this.valueToXmlInner(v)}</value>`).join("");
      return `<array><data>${items}</data></array>`;
    }
    if (typeof value === "object") {
      const members = Object.entries(value)
        .map(([k, v]) => `<member><name>${k}</name><value>${this.valueToXmlInner(v)}</value></member>`)
        .join("");
      return `<struct>${members}</struct>`;
    }
    return `<string>${value}</string>`;
  }

  private escapeXml(str: string): string {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  private parseXmlRpcInt(xml: string): number | null {
    const match = xml.match(/<int>(\d+)<\/int>/);
    return match ? parseInt(match[1], 10) : null;
  }

  private parseXmlRpcResponse(xml: string): any {
    // Check for fault
    if (xml.includes("<fault>")) {
      const faultMatch = xml.match(/<string>([^<]+)<\/string>/);
      throw new Error(`Odoo error: ${faultMatch ? faultMatch[1] : "Unknown error"}`);
    }

    // Handle array of structs (most common response)
    if (xml.includes("<array>")) {
      return this.parseArray(xml);
    }

    // Handle single int
    const intMatch = xml.match(/<int>(-?\d+)<\/int>/);
    if (intMatch) {
      return parseInt(intMatch[1], 10);
    }

    // Handle boolean
    const boolMatch = xml.match(/<boolean>([01])<\/boolean>/);
    if (boolMatch) {
      return boolMatch[1] === "1";
    }

    // Handle string
    const stringMatch = xml.match(/<string>([^<]*)<\/string>/);
    if (stringMatch) {
      return stringMatch[1];
    }

    return null;
  }

  private parseArray(xml: string): any[] {
    const results: any[] = [];
    const dataMatch = xml.match(/<data>([\s\S]*?)<\/data>/);
    if (!dataMatch) return results;

    const structMatches = dataMatch[1].matchAll(/<struct>([\s\S]*?)<\/struct>/g);
    for (const structMatch of structMatches) {
      const obj: any = {};
      const memberMatches = structMatch[1].matchAll(
        /<member>\s*<name>([^<]+)<\/name>\s*<value>([\s\S]*?)<\/value>\s*<\/member>/g
      );

      for (const memberMatch of memberMatches) {
        const name = memberMatch[1];
        const valueContent = memberMatch[2];
        obj[name] = this.parseValue(valueContent);
      }

      if (Object.keys(obj).length > 0) {
        results.push(obj);
      }
    }

    // If no structs found, try parsing simple values
    if (results.length === 0) {
      const valueMatches = dataMatch[1].matchAll(/<value>([\s\S]*?)<\/value>/g);
      for (const valueMatch of valueMatches) {
        const parsed = this.parseValue(valueMatch[1]);
        if (parsed !== null) {
          results.push(parsed);
        }
      }
    }

    return results;
  }

  private parseValue(content: string): any {
    // Integer
    const intMatch = content.match(/<int>(-?\d+)<\/int>/);
    if (intMatch) return parseInt(intMatch[1], 10);

    // Double
    const doubleMatch = content.match(/<double>([^<]+)<\/double>/);
    if (doubleMatch) return parseFloat(doubleMatch[1]);

    // Boolean
    const boolMatch = content.match(/<boolean>([01])<\/boolean>/);
    if (boolMatch) return boolMatch[1] === "1";

    // String
    const stringMatch = content.match(/<string>([^<]*)<\/string>/);
    if (stringMatch) return stringMatch[1];

    // Array (for many2one fields like [id, "name"])
    if (content.includes("<array>")) {
      const arrayItems: any[] = [];
      const itemMatches = content.matchAll(/<value>([\s\S]*?)<\/value>/g);
      for (const itemMatch of itemMatches) {
        const parsed = this.parseValue(itemMatch[1]);
        if (parsed !== null) {
          arrayItems.push(parsed);
        }
      }
      return arrayItems.length > 0 ? arrayItems : null;
    }

    // False (Odoo returns <boolean>0</boolean> or just empty for false)
    if (content.trim() === "" || content.includes("<boolean>0</boolean>")) {
      return false;
    }

    return null;
  }
}

/**
 * Create Fleet client from environment or settings
 */
export function createOdooFleetClient(config?: Partial<OdooConfig>): OdooFleetClient {
  return new OdooFleetClient({
    url: config?.url || process.env.ODOO_URL || "",
    db: config?.db || process.env.ODOO_DB || "",
    username: config?.username || process.env.ODOO_USER || "",
    apiKey: config?.apiKey || process.env.ODOO_API_KEY || "",
  });
}
