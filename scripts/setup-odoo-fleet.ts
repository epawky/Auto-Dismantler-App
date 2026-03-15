/**
 * Odoo Fleet Setup Script for Mini Donor Vehicles
 *
 * This script sets up the Fleet module with:
 * - Custom fields for donor vehicle tracking
 * - Workflow stages for yard operations
 *
 * Usage: npx tsx scripts/setup-odoo-fleet.ts
 *
 * Requires environment variables:
 *   ODOO_URL=https://your-company.odoo.com
 *   ODOO_DB=your-database
 *   ODOO_USER=your-email@example.com
 *   ODOO_API_KEY=your-api-key
 */

import 'dotenv/config';

interface OdooConfig {
  url: string;
  db: string;
  username: string;
  apiKey: string;
}

class OdooFleetSetup {
  private config: OdooConfig;
  private uid: number | null = null;

  constructor() {
    const url = process.env.ODOO_URL;
    const db = process.env.ODOO_DB;
    const username = process.env.ODOO_USER;
    const apiKey = process.env.ODOO_API_KEY;

    if (!url || !db || !username || !apiKey) {
      throw new Error(
        'Missing Odoo credentials. Set ODOO_URL, ODOO_DB, ODOO_USER, ODOO_API_KEY in .env'
      );
    }

    this.config = { url, db, username, apiKey };
  }

  async authenticate(): Promise<number> {
    console.log(`Connecting to Odoo at ${this.config.url}...`);

    const response = await fetch(`${this.config.url}/xmlrpc/2/common`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: this.buildXmlRpcRequest('authenticate', [
        this.config.db,
        this.config.username,
        this.config.apiKey,
        {},
      ]),
    });

    const text = await response.text();
    const uid = this.parseXmlRpcInt(text);

    if (!uid) {
      throw new Error('Odoo authentication failed');
    }

    this.uid = uid;
    console.log(`Authenticated as UID: ${uid}`);
    return uid;
  }

  async execute(model: string, method: string, args: any[], kwargs: any = {}): Promise<any> {
    if (!this.uid) {
      await this.authenticate();
    }

    const response = await fetch(`${this.config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: this.buildXmlRpcRequest('execute_kw', [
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

  /**
   * Create Fleet vehicle stages for yard workflow
   */
  async createFleetStages(): Promise<void> {
    console.log('\n=== Creating Fleet Vehicle Stages ===');

    const stages = [
      { name: 'Arrived', sequence: 1, fold: false },
      { name: 'Inspected', sequence: 2, fold: false },
      { name: 'Tagged', sequence: 3, fold: false },
      { name: 'Dismantling', sequence: 4, fold: false },
      { name: 'Parts Listed', sequence: 5, fold: false },
      { name: 'Shell Scrap', sequence: 6, fold: true },
      { name: 'Closed', sequence: 7, fold: true },
    ];

    for (const stage of stages) {
      // Check if stage exists
      const existing = await this.execute(
        'fleet.vehicle.state',
        'search',
        [[['name', '=', stage.name]]],
        { limit: 1 }
      );

      if (existing && existing.length > 0) {
        console.log(`  Stage "${stage.name}" already exists (ID: ${existing[0]})`);
      } else {
        const id = await this.execute('fleet.vehicle.state', 'create', [stage]);
        console.log(`  Created stage "${stage.name}" (ID: ${id})`);
      }
    }
  }

  /**
   * Create custom fields on fleet.vehicle model
   * Note: This requires technical access / developer mode in Odoo
   */
  async createCustomFields(): Promise<void> {
    console.log('\n=== Creating Custom Fields on fleet.vehicle ===');

    // Get the fleet.vehicle model ID
    const modelIds = await this.execute(
      'ir.model',
      'search',
      [[['model', '=', 'fleet.vehicle']]],
      { limit: 1 }
    );

    if (!modelIds || modelIds.length === 0) {
      console.log('  ERROR: Fleet module not installed. Please install Fleet app first.');
      return;
    }

    const modelId = modelIds[0];
    console.log(`  Found fleet.vehicle model (ID: ${modelId})`);

    const customFields = [
      {
        name: 'x_stock_number',
        field_description: 'Stock Number',
        ttype: 'char',
        model_id: modelId,
        help: 'Internal stock/donor vehicle ID',
      },
      {
        name: 'x_platform_code',
        field_description: 'Platform Code',
        ttype: 'selection',
        model_id: modelId,
        selection: '[("R50","R50"),("R52","R52"),("R53","R53"),("R55","R55"),("R56","R56"),("R57","R57"),("R58","R58"),("R59","R59"),("R60","R60"),("R61","R61"),("F54","F54"),("F55","F55"),("F56","F56"),("F57","F57")]',
        help: 'Mini platform generation code',
      },
      {
        name: 'x_generation',
        field_description: 'Generation',
        ttype: 'selection',
        model_id: modelId,
        selection: '[("gen1","Gen 1 (R50/R52/R53)"),("gen2","Gen 2 (R55-R61)"),("gen3","Gen 3 (F54-F57)")]',
        help: 'Mini generation',
      },
      {
        name: 'x_body_style',
        field_description: 'Body Style',
        ttype: 'selection',
        model_id: modelId,
        selection: '[("hatch","Hatchback"),("convertible","Convertible"),("clubman","Clubman"),("countryman","Countryman"),("coupe","Coupe"),("roadster","Roadster"),("paceman","Paceman")]',
        help: 'Vehicle body style',
      },
      {
        name: 'x_engine_code',
        field_description: 'Engine Code',
        ttype: 'char',
        model_id: modelId,
        help: 'Engine code (e.g., B48, N14, N18)',
      },
      {
        name: 'x_transmission_type',
        field_description: 'Transmission',
        ttype: 'selection',
        model_id: modelId,
        selection: '[("6mt","6-Speed Manual"),("5mt","5-Speed Manual"),("6at","6-Speed Auto"),("8at","8-Speed Auto"),("cvt","CVT")]',
        help: 'Transmission type',
      },
      {
        name: 'x_teardown_status',
        field_description: 'Teardown Status',
        ttype: 'selection',
        model_id: modelId,
        selection: '[("pending","Pending"),("in_progress","In Progress"),("complete","Complete")]',
        help: 'Current teardown status',
      },
      {
        name: 'x_arrival_date',
        field_description: 'Arrival Date',
        ttype: 'date',
        model_id: modelId,
        help: 'Date vehicle arrived at yard',
      },
      {
        name: 'x_yard_row',
        field_description: 'Yard Row',
        ttype: 'char',
        model_id: modelId,
        help: 'Row location in yard',
      },
      {
        name: 'x_yard_slot',
        field_description: 'Yard Slot',
        ttype: 'char',
        model_id: modelId,
        help: 'Slot location in yard',
      },
      {
        name: 'x_purchase_cost',
        field_description: 'Purchase Cost',
        ttype: 'monetary',
        model_id: modelId,
        help: 'Vehicle purchase cost',
      },
      {
        name: 'x_salvage_title',
        field_description: 'Salvage Title',
        ttype: 'boolean',
        model_id: modelId,
        help: 'Is this a salvage title vehicle?',
      },
      {
        name: 'x_parts_ready',
        field_description: 'Parts Ready',
        ttype: 'boolean',
        model_id: modelId,
        help: 'Are parts ready for listing?',
      },
      {
        name: 'x_exterior_color',
        field_description: 'Exterior Color',
        ttype: 'char',
        model_id: modelId,
        help: 'Exterior paint color',
      },
      {
        name: 'x_interior_color',
        field_description: 'Interior Color',
        ttype: 'char',
        model_id: modelId,
        help: 'Interior color/material',
      },
      {
        name: 'x_notes',
        field_description: 'Notes',
        ttype: 'text',
        model_id: modelId,
        help: 'Additional notes about this donor vehicle',
      },
    ];

    for (const field of customFields) {
      // Check if field already exists
      const existing = await this.execute(
        'ir.model.fields',
        'search',
        [[['name', '=', field.name], ['model_id', '=', modelId]]],
        { limit: 1 }
      );

      if (existing && existing.length > 0) {
        console.log(`  Field "${field.name}" already exists`);
      } else {
        try {
          const id = await this.execute('ir.model.fields', 'create', [field]);
          console.log(`  Created field "${field.name}" (ID: ${id})`);
        } catch (error: any) {
          console.log(`  ERROR creating "${field.name}": ${error.message || error}`);
        }
      }
    }
  }

  /**
   * Check if Fleet module is installed
   */
  async checkFleetInstalled(): Promise<boolean> {
    console.log('\n=== Checking Fleet Module ===');

    // Use raw XML-RPC call with better parsing
    if (!this.uid) {
      await this.authenticate();
    }

    const response = await fetch(`${this.config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: this.buildXmlRpcRequest('execute_kw', [
        this.config.db,
        this.uid,
        this.config.apiKey,
        'ir.module.module',
        'search_read',
        [[['name', '=', 'fleet']]],
        { fields: ['name', 'state'] },
      ]),
    });

    const text = await response.text();

    // Check if fleet is in the response and state is installed
    const hasFleet = text.includes('<string>fleet</string>');
    const isInstalled = text.includes('<string>installed</string>');

    if (hasFleet && isInstalled) {
      console.log('  Fleet module is installed');
      return true;
    }

    console.log('  Fleet module not found or not installed');
    return false;
  }

  /**
   * Create a test donor vehicle
   */
  async createTestVehicle(): Promise<void> {
    console.log('\n=== Creating Test Donor Vehicle ===');

    // Get a default stage
    const stages = await this.execute(
      'fleet.vehicle.state',
      'search',
      [[['name', '=', 'Arrived']]],
      { limit: 1 }
    );

    const stageId = stages && stages.length > 0 ? stages[0] : false;

    // Get or create a vehicle model for Mini
    let modelId = await this.getOrCreateVehicleModel();

    const testVehicle = {
      name: 'TEST-001 - 2018 Mini Cooper S',
      license_plate: 'TEST001',
      vin_sn: 'WMWXP5C50J2A12345',
      model_id: modelId,
      state_id: stageId,
      x_stock_number: 'TEST-001',
      x_platform_code: 'F56',
      x_generation: 'gen3',
      x_body_style: 'hatch',
      x_engine_code: 'B48',
      x_transmission_type: '6mt',
      x_teardown_status: 'pending',
      x_arrival_date: new Date().toISOString().split('T')[0],
      x_yard_row: 'A',
      x_yard_slot: '1',
      x_salvage_title: false,
      x_parts_ready: false,
      x_exterior_color: 'British Racing Green',
      x_interior_color: 'Black Leather',
      x_notes: 'Test donor vehicle created by setup script',
    };

    // Check if test vehicle exists
    const existing = await this.execute(
      'fleet.vehicle',
      'search',
      [[['x_stock_number', '=', 'TEST-001']]],
      { limit: 1 }
    );

    if (existing && existing.length > 0) {
      console.log(`  Test vehicle already exists (ID: ${existing[0]})`);
    } else {
      try {
        const id = await this.execute('fleet.vehicle', 'create', [testVehicle]);
        console.log(`  Created test vehicle (ID: ${id})`);
      } catch (error: any) {
        console.log(`  ERROR: ${error.message || error}`);
        console.log('  This may be because custom fields are not yet active.');
        console.log('  Try refreshing Odoo or re-running the script.');
      }
    }
  }

  /**
   * Get or create Mini vehicle brand and model
   */
  async getOrCreateVehicleModel(): Promise<number> {
    // Check for Mini brand
    let brandIds = await this.execute(
      'fleet.vehicle.model.brand',
      'search',
      [[['name', 'ilike', 'mini']]],
      { limit: 1 }
    );

    let brandId: number;
    if (brandIds && brandIds.length > 0) {
      brandId = brandIds[0];
      console.log(`  Found Mini brand (ID: ${brandId})`);
    } else {
      brandId = await this.execute('fleet.vehicle.model.brand', 'create', [
        { name: 'Mini' },
      ]);
      console.log(`  Created Mini brand (ID: ${brandId})`);
    }

    // Check for Cooper S model
    let modelIds = await this.execute(
      'fleet.vehicle.model',
      'search',
      [[['name', '=', 'Cooper S'], ['brand_id', '=', brandId]]],
      { limit: 1 }
    );

    if (modelIds && modelIds.length > 0) {
      console.log(`  Found Cooper S model (ID: ${modelIds[0]})`);
      return modelIds[0];
    }

    const modelId = await this.execute('fleet.vehicle.model', 'create', [
      { name: 'Cooper S', brand_id: brandId },
    ]);
    console.log(`  Created Cooper S model (ID: ${modelId})`);
    return modelId;
  }

  // XML-RPC helpers
  private buildXmlRpcRequest(method: string, params: any[]): string {
    const paramXml = params.map((p) => this.valueToXml(p)).join('');
    return `<?xml version="1.0"?>
<methodCall>
  <methodName>${method}</methodName>
  <params>${paramXml}</params>
</methodCall>`;
  }

  private valueToXml(value: any): string {
    if (value === null || value === undefined) {
      return '<param><value><boolean>0</boolean></value></param>';
    }
    if (typeof value === 'string') {
      return `<param><value><string>${this.escapeXml(value)}</string></value></param>`;
    }
    if (typeof value === 'number') {
      if (Number.isInteger(value)) {
        return `<param><value><int>${value}</int></value></param>`;
      }
      return `<param><value><double>${value}</double></value></param>`;
    }
    if (typeof value === 'boolean') {
      return `<param><value><boolean>${value ? 1 : 0}</boolean></value></param>`;
    }
    if (Array.isArray(value)) {
      const items = value.map((v) => `<value>${this.valueToXmlInner(v)}</value>`).join('');
      return `<param><value><array><data>${items}</data></array></value></param>`;
    }
    if (typeof value === 'object') {
      const members = Object.entries(value)
        .map(([k, v]) => `<member><name>${k}</name><value>${this.valueToXmlInner(v)}</value></member>`)
        .join('');
      return `<param><value><struct>${members}</struct></value></param>`;
    }
    return `<param><value><string>${value}</string></value></param>`;
  }

  private valueToXmlInner(value: any): string {
    if (value === null || value === undefined) {
      return '<boolean>0</boolean>';
    }
    if (typeof value === 'string') {
      return `<string>${this.escapeXml(value)}</string>`;
    }
    if (typeof value === 'number') {
      return Number.isInteger(value) ? `<int>${value}</int>` : `<double>${value}</double>`;
    }
    if (typeof value === 'boolean') {
      return `<boolean>${value ? 1 : 0}</boolean>`;
    }
    if (Array.isArray(value)) {
      const items = value.map((v) => `<value>${this.valueToXmlInner(v)}</value>`).join('');
      return `<array><data>${items}</data></array>`;
    }
    if (typeof value === 'object') {
      const members = Object.entries(value)
        .map(([k, v]) => `<member><name>${k}</name><value>${this.valueToXmlInner(v)}</value></member>`)
        .join('');
      return `<struct>${members}</struct>`;
    }
    return `<string>${value}</string>`;
  }

  private escapeXml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  private parseXmlRpcInt(xml: string): number | null {
    const match = xml.match(/<int>(\d+)<\/int>/);
    return match ? parseInt(match[1], 10) : null;
  }

  private parseXmlRpcResponse(xml: string): any {
    // Check for fault
    if (xml.includes('<fault>')) {
      const faultMatch = xml.match(/<string>([^<]+)<\/string>/);
      throw new Error(`Odoo error: ${faultMatch ? faultMatch[1] : 'Unknown error'}`);
    }

    // Handle array response
    if (xml.includes('<array>')) {
      const items: any[] = [];
      const dataMatch = xml.match(/<data>([\s\S]*?)<\/data>/);
      if (dataMatch) {
        const valueMatches = dataMatch[1].matchAll(/<value>[\s\S]*?<(int|string|boolean)>([^<]*)<\/\1>[\s\S]*?<\/value>/g);
        for (const m of valueMatches) {
          if (m[1] === 'int') {
            items.push(parseInt(m[2], 10));
          } else if (m[1] === 'boolean') {
            items.push(m[2] === '1');
          } else {
            items.push(m[2]);
          }
        }

        // Also handle struct items (for search_read)
        const structMatches = dataMatch[1].matchAll(/<struct>([\s\S]*?)<\/struct>/g);
        for (const sm of structMatches) {
          const obj: any = {};
          const memberMatches = sm[1].matchAll(/<member>[\s\S]*?<name>([^<]+)<\/name>[\s\S]*?<value>[\s\S]*?<(int|string|boolean)>([^<]*)<\/\2>[\s\S]*?<\/value>[\s\S]*?<\/member>/g);
          for (const mm of memberMatches) {
            if (mm[2] === 'int') {
              obj[mm[1]] = parseInt(mm[3], 10);
            } else if (mm[2] === 'boolean') {
              obj[mm[1]] = mm[3] === '1';
            } else {
              obj[mm[1]] = mm[3];
            }
          }
          if (Object.keys(obj).length > 0) {
            items.push(obj);
          }
        }
      }
      return items.length > 0 ? items : null;
    }

    // Handle single int
    const intMatch = xml.match(/<int>(\d+)<\/int>/);
    if (intMatch) {
      return parseInt(intMatch[1], 10);
    }

    // Handle boolean
    const boolMatch = xml.match(/<boolean>([01])<\/boolean>/);
    if (boolMatch) {
      return boolMatch[1] === '1';
    }

    return null;
  }
}

async function main() {
  console.log('=========================================');
  console.log('  Odoo Fleet Setup for Mini Donor Yard');
  console.log('=========================================');

  try {
    const setup = new OdooFleetSetup();

    // Authenticate
    await setup.authenticate();

    // Check Fleet module
    const fleetInstalled = await setup.checkFleetInstalled();
    if (!fleetInstalled) {
      console.log('\nPlease install the Fleet module in Odoo first.');
      process.exit(1);
    }

    // Create stages
    await setup.createFleetStages();

    // Create custom fields
    await setup.createCustomFields();

    // Create test vehicle
    await setup.createTestVehicle();

    console.log('\n=========================================');
    console.log('  Setup Complete!');
    console.log('=========================================');
    console.log('\nNext steps:');
    console.log('1. Open Odoo and go to Fleet > Configuration > Vehicle Models');
    console.log('2. Add more Mini models (Cooper, Cooper S, JCW, etc.)');
    console.log('3. Go to Fleet > Vehicles to see your test vehicle');
    console.log('4. Customize the kanban view to show your custom fields');
    console.log('\nYou may need to refresh Odoo or clear browser cache');
    console.log('to see the new custom fields in the vehicle form.');

  } catch (error) {
    console.error('\nSetup failed:', error);
    process.exit(1);
  }
}

main();
