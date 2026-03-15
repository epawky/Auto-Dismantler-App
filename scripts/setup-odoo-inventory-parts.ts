/**
 * Set up Inventory Parts System
 *
 * Creates:
 * - x_inventory_part model for harvested parts
 * - x_warehouse_location model for storage locations
 * - Serial number sequence
 * - Harvest Part action on dismantle items
 */
import 'dotenv/config';

const config = {
  url: process.env.ODOO_URL!,
  db: process.env.ODOO_DB!,
  username: process.env.ODOO_USER!,
  apiKey: process.env.ODOO_API_KEY!,
};

function escapeXml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function valueToXmlInner(value: any): string {
  if (value === null || value === undefined) return '<boolean>0</boolean>';
  if (typeof value === 'string') return `<string>${escapeXml(value)}</string>`;
  if (typeof value === 'number') return Number.isInteger(value) ? `<int>${value}</int>` : `<double>${value}</double>`;
  if (typeof value === 'boolean') return `<boolean>${value ? 1 : 0}</boolean>`;
  if (Array.isArray(value)) {
    const items = value.map((v) => `<value>${valueToXmlInner(v)}</value>`).join('');
    return `<array><data>${items}</data></array>`;
  }
  if (typeof value === 'object') {
    const members = Object.entries(value).map(([k, v]) => `<member><name>${k}</name><value>${valueToXmlInner(v)}</value></member>`).join('');
    return `<struct>${members}</struct>`;
  }
  return `<string>${value}</string>`;
}

function valueToXml(value: any): string {
  if (Array.isArray(value)) {
    const items = value.map((v) => `<value>${valueToXmlInner(v)}</value>`).join('');
    return `<param><value><array><data>${items}</data></array></value></param>`;
  }
  if (typeof value === 'object' && value !== null) {
    const members = Object.entries(value).map(([k, v]) => `<member><name>${k}</name><value>${valueToXmlInner(v)}</value></member>`).join('');
    return `<param><value><struct>${members}</struct></value></param>`;
  }
  if (typeof value === 'string') return `<param><value><string>${escapeXml(value)}</string></value></param>`;
  if (typeof value === 'number') return `<param><value><int>${value}</int></value></param>`;
  if (typeof value === 'boolean') return `<param><value><boolean>${value ? 1 : 0}</boolean></value></param>`;
  return `<param><value><boolean>0</boolean></value></param>`;
}

function buildXmlRpcRequest(method: string, params: any[]): string {
  return `<?xml version="1.0"?><methodCall><methodName>${method}</methodName><params>${params.map(p => valueToXml(p)).join('')}</params></methodCall>`;
}

async function execute(uid: number, model: string, method: string, args: any[], kwargs: any = {}): Promise<any> {
  const response = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey, model, method, args, kwargs,
    ]),
  });
  const text = await response.text();

  if (text.includes('<fault>')) {
    const faultMatch = text.match(/<string>([^<]+)<\/string>/);
    throw new Error(`Odoo error: ${faultMatch ? faultMatch[1] : 'Unknown'}`);
  }

  const intMatch = text.match(/<int>(\d+)<\/int>/);
  if (intMatch) return parseInt(intMatch[1], 10);

  if (text.includes('<boolean>1</boolean>') || text.includes('True')) return true;

  return text;
}

async function createModel(uid: number, name: string, model: string): Promise<number> {
  const existingRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', model]]],
      { limit: 1 },
    ]),
  });
  const existingText = await existingRes.text();
  if (existingText.includes('<int>')) {
    const id = parseInt(existingText.match(/<int>(\d+)<\/int>/)?.[1] || '0');
    console.log(`  Model ${model} already exists (ID: ${id})`);
    return id;
  }

  const id = await execute(uid, 'ir.model', 'create', [{ name, model, state: 'manual' }]);
  console.log(`  Created model ${model} (ID: ${id})`);
  return id;
}

async function createField(uid: number, modelId: number, field: any): Promise<void> {
  const existingRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model.fields', 'search',
      [[['name', '=', field.name], ['model_id', '=', modelId]]],
      { limit: 1 },
    ]),
  });
  const existingText = await existingRes.text();
  if (existingText.includes('<int>')) {
    return; // Already exists
  }

  await execute(uid, 'ir.model.fields', 'create', [{ ...field, model_id: modelId }]);
  process.stdout.write('.');
}

async function main() {
  console.log('Setting up Inventory Parts System...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // ==================== 1. Create x_warehouse_location model ====================
  console.log('\n=== Creating x_warehouse_location model ===');
  const locationModelId = await createModel(uid, 'Warehouse Location', 'x_warehouse_location');

  const locationFields = [
    { name: 'x_name', field_description: 'Location Name', ttype: 'char', required: true },
    { name: 'x_code', field_description: 'Location Code', ttype: 'char' },
    { name: 'x_parent_id', field_description: 'Parent Location', ttype: 'many2one', relation: 'x_warehouse_location' },
    { name: 'x_full_path', field_description: 'Full Path', ttype: 'char' },
    { name: 'x_location_type', field_description: 'Type', ttype: 'selection',
      selection: '[("warehouse","Warehouse"),("zone","Zone"),("rack","Rack"),("shelf","Shelf"),("bin","Bin")]' },
    { name: 'x_active', field_description: 'Active', ttype: 'boolean' },
  ];

  console.log('  Creating fields');
  for (const field of locationFields) {
    await createField(uid, locationModelId, field);
  }
  console.log(' Done');

  // ==================== 2. Create x_inventory_part model ====================
  console.log('\n=== Creating x_inventory_part model ===');
  const partModelId = await createModel(uid, 'Inventory Part', 'x_inventory_part');

  const partFields = [
    // Identity
    { name: 'x_name', field_description: 'Part Name', ttype: 'char', required: true },
    { name: 'x_serial', field_description: 'Serial Number', ttype: 'char', required: true },
    { name: 'x_part_type', field_description: 'Part Type', ttype: 'char' },
    { name: 'x_category', field_description: 'Category', ttype: 'selection',
      selection: '[("engine","Engine"),("drivetrain","Drivetrain"),("electrical","Electrical"),("interior","Interior"),("exterior","Exterior"),("suspension","Suspension"),("cooling","Cooling"),("exhaust","Exhaust"),("fuel","Fuel System"),("other","Other")]' },

    // Source vehicle
    { name: 'x_source_vehicle_id', field_description: 'Source Vehicle', ttype: 'many2one', relation: 'fleet.vehicle', on_delete: 'set null' },
    { name: 'x_donor_id', field_description: 'Donor ID', ttype: 'char' },
    { name: 'x_platform', field_description: 'Platform', ttype: 'char' },
    { name: 'x_year', field_description: 'Year', ttype: 'integer' },
    { name: 'x_color', field_description: 'Color', ttype: 'char' },
    { name: 'x_vin', field_description: 'Source VIN', ttype: 'char' },

    // Condition & value
    { name: 'x_condition', field_description: 'Condition', ttype: 'selection',
      selection: '[("A","A - Excellent"),("B","B - Good"),("C","C - Fair"),("D","D - Poor"),("X","X - For Parts Only")]' },
    { name: 'x_condition_notes', field_description: 'Condition Notes', ttype: 'text' },
    { name: 'x_price', field_description: 'Sale Price', ttype: 'float' },
    { name: 'x_cost', field_description: 'Cost', ttype: 'float' },

    // Location
    { name: 'x_location_id', field_description: 'Location', ttype: 'many2one', relation: 'x_warehouse_location' },
    { name: 'x_location_text', field_description: 'Location (Text)', ttype: 'char' },

    // Status
    { name: 'x_status', field_description: 'Status', ttype: 'selection',
      selection: '[("available","Available"),("reserved","Reserved"),("sold","Sold"),("shipped","Shipped"),("returned","Returned"),("scrapped","Scrapped")]' },

    // Traceability
    { name: 'x_dismantle_item_id', field_description: 'Dismantle Item', ttype: 'many2one', relation: 'x_dismantle_item' },
    { name: 'x_harvest_date', field_description: 'Harvest Date', ttype: 'datetime' },
    { name: 'x_harvested_by', field_description: 'Harvested By', ttype: 'many2one', relation: 'res.users' },

    // Shopify sync
    { name: 'x_shopify_product_id', field_description: 'Shopify Product ID', ttype: 'char' },
    { name: 'x_shopify_variant_id', field_description: 'Shopify Variant ID', ttype: 'char' },
    { name: 'x_shopify_synced', field_description: 'Synced to Shopify', ttype: 'boolean' },
    { name: 'x_shopify_listed', field_description: 'Listed on Shopify', ttype: 'boolean' },

    // Notes
    { name: 'x_notes', field_description: 'Notes', ttype: 'text' },
  ];

  console.log('  Creating fields');
  for (const field of partFields) {
    await createField(uid, partModelId, field);
  }
  console.log(' Done');

  // ==================== 3. Add inventory_part_id to dismantle_item ====================
  console.log('\n=== Adding inventory link to x_dismantle_item ===');

  const dismantleItemModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'x_dismantle_item']]],
      { limit: 1 },
    ]),
  });
  const dismantleItemModelId = parseInt((await dismantleItemModelRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  await createField(uid, dismantleItemModelId, {
    name: 'x_inventory_part_id',
    field_description: 'Inventory Part',
    ttype: 'many2one',
    relation: 'x_inventory_part',
  });
  console.log('  Added x_inventory_part_id field');

  // ==================== 4. Add inventory parts to vehicle ====================
  console.log('\n=== Adding inventory parts link to fleet.vehicle ===');

  const vehicleModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'fleet.vehicle']]],
      { limit: 1 },
    ]),
  });
  const vehicleModelId = parseInt((await vehicleModelRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  await createField(uid, vehicleModelId, {
    name: 'x_inventory_part_ids',
    field_description: 'Inventory Parts',
    ttype: 'one2many',
    relation: 'x_inventory_part',
    relation_field: 'x_source_vehicle_id',
  });
  console.log('  Added x_inventory_part_ids field');

  // ==================== 5. Create sequences ====================
  console.log('\n=== Creating serial number sequence ===');

  const seqCheck = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.sequence', 'search',
      [[['code', '=', 'inventory.part.serial']]],
      { limit: 1 },
    ]),
  });
  const seqCheckText = await seqCheck.text();

  if (!seqCheckText.includes('<int>')) {
    await execute(uid, 'ir.sequence', 'create', [{
      name: 'Inventory Part Serial',
      code: 'inventory.part.serial',
      prefix: '%(y)s-',
      padding: 5,
      use_date_range: true,
    }]);
    console.log('  Created inventory.part.serial sequence');
  } else {
    console.log('  Sequence already exists');
  }

  // ==================== 6. Create access rights ====================
  console.log('\n=== Setting up access rights ===');

  for (const modelId of [locationModelId, partModelId]) {
    const existingAccessRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.access', 'search',
        [[['model_id', '=', modelId]]],
        { limit: 1 },
      ]),
    });
    const existingAccessText = await existingAccessRes.text();

    if (!existingAccessText.includes('<int>')) {
      await execute(uid, 'ir.model.access', 'create', [{
        name: `access_model_${modelId}_user`,
        model_id: modelId,
        group_id: false,
        perm_read: true,
        perm_write: true,
        perm_create: true,
        perm_unlink: true,
      }]);
    }
  }
  console.log('  Access rights configured');

  // ==================== 7. Create default warehouse locations ====================
  console.log('\n=== Creating default warehouse locations ===');

  // Create main warehouse
  const warehouseId = await execute(uid, 'x_warehouse_location', 'create', [{
    x_name: 'Main Warehouse',
    x_code: 'WH',
    x_location_type: 'warehouse',
    x_active: true,
    x_full_path: 'Main Warehouse',
  }]);
  console.log(`  Created Main Warehouse (ID: ${warehouseId})`);

  // Create zones
  const zones = [
    { name: 'Engine Parts', code: 'ENG', type: 'zone' },
    { name: 'Drivetrain', code: 'DRV', type: 'zone' },
    { name: 'Body Panels', code: 'BDY', type: 'zone' },
    { name: 'Interior Parts', code: 'INT', type: 'zone' },
    { name: 'Electrical', code: 'ELE', type: 'zone' },
    { name: 'Suspension', code: 'SUS', type: 'zone' },
  ];

  for (const zone of zones) {
    const zoneId = await execute(uid, 'x_warehouse_location', 'create', [{
      x_name: zone.name,
      x_code: zone.code,
      x_parent_id: warehouseId,
      x_location_type: zone.type,
      x_active: true,
      x_full_path: `Main Warehouse / ${zone.name}`,
    }]);

    // Create some racks in each zone
    for (let i = 1; i <= 3; i++) {
      await execute(uid, 'x_warehouse_location', 'create', [{
        x_name: `Rack ${String.fromCharCode(64 + i)}`,
        x_code: `${zone.code}-R${i}`,
        x_parent_id: zoneId,
        x_location_type: 'rack',
        x_active: true,
        x_full_path: `Main Warehouse / ${zone.name} / Rack ${String.fromCharCode(64 + i)}`,
      }]);
    }
  }
  console.log('  Created zones and racks');

  // ==================== 8. Create views for inventory parts ====================
  console.log('\n=== Creating views ===');

  // List view
  await execute(uid, 'ir.ui.view', 'create', [{
    name: 'x_inventory_part.list',
    model: 'x_inventory_part',
    type: 'list',
    arch: `<?xml version="1.0"?>
<list string="Inventory Parts">
  <field name="x_serial"/>
  <field name="x_name"/>
  <field name="x_category"/>
  <field name="x_platform"/>
  <field name="x_year"/>
  <field name="x_condition"/>
  <field name="x_price"/>
  <field name="x_location_text"/>
  <field name="x_status"/>
  <field name="x_shopify_listed"/>
</list>`,
  }]);

  // Form view
  await execute(uid, 'ir.ui.view', 'create', [{
    name: 'x_inventory_part.form',
    model: 'x_inventory_part',
    type: 'form',
    arch: `<?xml version="1.0"?>
<form string="Inventory Part">
  <header>
    <field name="x_status" widget="statusbar" statusbar_visible="available,reserved,sold,shipped"/>
  </header>
  <sheet>
    <div class="oe_title">
      <label for="x_serial"/>
      <h1><field name="x_serial"/></h1>
      <label for="x_name"/>
      <h2><field name="x_name"/></h2>
    </div>
    <group>
      <group string="Part Info">
        <field name="x_part_type"/>
        <field name="x_category"/>
        <field name="x_condition"/>
        <field name="x_condition_notes"/>
      </group>
      <group string="Pricing">
        <field name="x_price"/>
        <field name="x_cost"/>
      </group>
    </group>
    <group>
      <group string="Source Vehicle">
        <field name="x_source_vehicle_id"/>
        <field name="x_donor_id"/>
        <field name="x_platform"/>
        <field name="x_year"/>
        <field name="x_color"/>
        <field name="x_vin"/>
      </group>
      <group string="Location">
        <field name="x_location_id"/>
        <field name="x_location_text"/>
      </group>
    </group>
    <group>
      <group string="Traceability">
        <field name="x_dismantle_item_id"/>
        <field name="x_harvest_date"/>
        <field name="x_harvested_by"/>
      </group>
      <group string="Shopify">
        <field name="x_shopify_product_id"/>
        <field name="x_shopify_variant_id"/>
        <field name="x_shopify_synced"/>
        <field name="x_shopify_listed"/>
      </group>
    </group>
    <notebook>
      <page string="Notes">
        <field name="x_notes"/>
      </page>
    </notebook>
  </sheet>
</form>`,
  }]);

  // Location list view
  await execute(uid, 'ir.ui.view', 'create', [{
    name: 'x_warehouse_location.list',
    model: 'x_warehouse_location',
    type: 'list',
    arch: `<?xml version="1.0"?>
<list string="Warehouse Locations">
  <field name="x_code"/>
  <field name="x_name"/>
  <field name="x_full_path"/>
  <field name="x_location_type"/>
  <field name="x_active"/>
</list>`,
  }]);

  console.log('  Created views');

  // ==================== 9. Create menu items ====================
  console.log('\n=== Creating menu items ===');

  // Get Fleet menu ID
  const fleetMenuRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.menu', 'search',
      [[['name', '=', 'Fleet']]],
      { limit: 1 },
    ]),
  });
  const fleetMenuId = parseInt((await fleetMenuRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  // Create actions
  const partsActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Inventory Parts',
    res_model: 'x_inventory_part',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
  }]);

  const locationsActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Warehouse Locations',
    res_model: 'x_warehouse_location',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
  }]);

  // Create menus
  await execute(uid, 'ir.ui.menu', 'create', [{
    name: 'Inventory Parts',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${partsActionId}`,
    sequence: 15,
  }]);

  await execute(uid, 'ir.ui.menu', 'create', [{
    name: 'Warehouse Locations',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${locationsActionId}`,
    sequence: 60,
  }]);

  console.log('  Created menu items');

  console.log('\n=== Inventory Parts System Setup Complete ===');
  console.log('\nModels created:');
  console.log('  - x_inventory_part: Harvested parts inventory');
  console.log('  - x_warehouse_location: Storage locations');
  console.log('\nMenus added to Fleet:');
  console.log('  - Inventory Parts');
  console.log('  - Warehouse Locations');
  console.log('\nNext: Run setup-odoo-harvest-action.ts to create the Harvest Part button');
}

main().catch(console.error);
