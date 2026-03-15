/**
 * Set up Standard Odoo Inventory Integration
 *
 * Uses standard Odoo models:
 * - product.template / product.product - Part type definitions
 * - stock.production.lot - Unique serial numbers
 * - stock.quant - Inventory quantities
 * - stock.location - Warehouse locations
 *
 * Plus custom linking:
 * - x_dismantle_item.product_id -> product.product
 * - x_dismantle_item.lot_id -> stock.production.lot
 * - stock.production.lot.x_source_vehicle_id -> fleet.vehicle
 * - stock.production.lot.x_dismantle_item_id -> x_dismantle_item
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
    return;
  }

  await execute(uid, 'ir.model.fields', 'create', [{ ...field, model_id: modelId }]);
  process.stdout.write('.');
}

async function main() {
  console.log('Setting up Standard Odoo Inventory Integration...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get model IDs
  const getModelId = async (model: string): Promise<number> => {
    const res = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model', 'search',
        [[['model', '=', model]]],
        { limit: 1 },
      ]),
    });
    const text = await res.text();
    return parseInt(text.match(/<int>(\d+)<\/int>/)?.[1] || '0');
  };

  const lotModelId = await getModelId('stock.lot');
  const productModelId = await getModelId('product.template');
  const dismantleItemModelId = await getModelId('x_dismantle_item');
  const vehicleModelId = await getModelId('fleet.vehicle');

  console.log(`stock.lot model ID: ${lotModelId}`);
  console.log(`product.template model ID: ${productModelId}`);
  console.log(`x_dismantle_item model ID: ${dismantleItemModelId}`);

  // ==================== 1. Add custom fields to stock.lot ====================
  console.log('\n=== Adding fields to stock.lot (serial/lot) ===');

  if (lotModelId) {
    const lotFields = [
      { name: 'x_source_vehicle_id', field_description: 'Source Vehicle', ttype: 'many2one', relation: 'fleet.vehicle' },
      { name: 'x_donor_id', field_description: 'Donor ID', ttype: 'char' },
      { name: 'x_dismantle_item_id', field_description: 'Dismantle Item', ttype: 'many2one', relation: 'x_dismantle_item' },
      { name: 'x_platform', field_description: 'Platform', ttype: 'char' },
      { name: 'x_year', field_description: 'Year', ttype: 'integer' },
      { name: 'x_color', field_description: 'Color', ttype: 'char' },
      { name: 'x_condition', field_description: 'Condition', ttype: 'selection',
        selection: '[("A","A - Excellent"),("B","B - Good"),("C","C - Fair"),("D","D - Core Only"),("X","X - Scrap")]' },
      { name: 'x_condition_notes', field_description: 'Condition Notes', ttype: 'text' },
      { name: 'x_harvest_date', field_description: 'Harvest Date', ttype: 'datetime' },
      { name: 'x_harvested_by', field_description: 'Harvested By', ttype: 'many2one', relation: 'res.users' },
    ];

    console.log('  Creating fields');
    for (const field of lotFields) {
      await createField(uid, lotModelId, field);
    }
    console.log(' Done');
  } else {
    console.log('  stock.lot model not found - is Inventory module installed?');
  }

  // ==================== 2. Add custom fields to product.template ====================
  console.log('\n=== Adding fields to product.template ===');

  if (productModelId) {
    const productFields = [
      { name: 'x_is_mini_part', field_description: 'Is MINI Part', ttype: 'boolean' },
      { name: 'x_part_category', field_description: 'Part Category', ttype: 'selection',
        selection: '[("engine","Engine"),("drivetrain","Drivetrain"),("electrical","Electrical"),("interior","Interior"),("exterior","Exterior"),("suspension","Suspension"),("cooling","Cooling"),("exhaust","Exhaust"),("fuel","Fuel System"),("other","Other")]' },
      { name: 'x_platforms', field_description: 'Compatible Platforms', ttype: 'char',
        help: 'Comma-separated list of compatible platforms (e.g., R56,R55,R57)' },
      { name: 'x_oem_part_number', field_description: 'OEM Part Number', ttype: 'char' },
      { name: 'x_interchange_numbers', field_description: 'Interchange Numbers', ttype: 'text' },
    ];

    console.log('  Creating fields');
    for (const field of productFields) {
      await createField(uid, productModelId, field);
    }
    console.log(' Done');
  }

  // ==================== 3. Update x_dismantle_item to link to product/lot ====================
  console.log('\n=== Updating x_dismantle_item with product/lot links ===');

  if (dismantleItemModelId) {
    const itemFields = [
      { name: 'x_product_id', field_description: 'Product', ttype: 'many2one', relation: 'product.product',
        help: 'The product type for this part' },
      { name: 'x_lot_id', field_description: 'Serial/Lot', ttype: 'many2one', relation: 'stock.lot',
        help: 'The unique serial number for the harvested part' },
    ];

    console.log('  Creating fields');
    for (const field of itemFields) {
      await createField(uid, dismantleItemModelId, field);
    }
    console.log(' Done');
  }

  // ==================== 4. Add harvested lots link to vehicle ====================
  console.log('\n=== Adding harvested lots link to fleet.vehicle ===');

  if (vehicleModelId && lotModelId) {
    await createField(uid, vehicleModelId, {
      name: 'x_lot_ids',
      field_description: 'Harvested Parts (Lots)',
      ttype: 'one2many',
      relation: 'stock.lot',
      relation_field: 'x_source_vehicle_id',
    });
    console.log('  Added x_lot_ids field');
  }

  // ==================== 5. Create product category for MINI parts ====================
  console.log('\n=== Creating MINI Parts product category ===');

  // Check if category exists
  const catRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'product.category', 'search',
      [[['name', '=', 'MINI Parts']]],
      { limit: 1 },
    ]),
  });
  const catText = await catRes.text();

  let miniPartsCategoryId: number;
  if (!catText.includes('<int>')) {
    miniPartsCategoryId = await execute(uid, 'product.category', 'create', [{
      name: 'MINI Parts',
    }]);
    console.log(`  Created MINI Parts category (ID: ${miniPartsCategoryId})`);

    // Create subcategories
    const subcategories = [
      'Engine & Drivetrain',
      'Electrical',
      'Interior',
      'Exterior & Body',
      'Suspension & Brakes',
      'Cooling & HVAC',
    ];

    for (const subcat of subcategories) {
      await execute(uid, 'product.category', 'create', [{
        name: subcat,
        parent_id: miniPartsCategoryId,
      }]);
    }
    console.log('  Created subcategories');
  } else {
    miniPartsCategoryId = parseInt(catText.match(/<int>(\d+)<\/int>/)?.[1] || '0');
    console.log(`  MINI Parts category already exists (ID: ${miniPartsCategoryId})`);
  }

  // ==================== 6. Create sample product templates ====================
  console.log('\n=== Creating sample product templates ===');

  const sampleProducts = [
    { name: 'Hood / Bonnet', category: 'exterior', platforms: 'R56,R55,R57,R58,R59', default_code: 'HOOD-R56' },
    { name: 'Turbocharger N18', category: 'engine', platforms: 'R56,R55,R57,R58,R59', default_code: 'TURBO-N18' },
    { name: 'Turbocharger N14', category: 'engine', platforms: 'R56,R55,R57', default_code: 'TURBO-N14' },
    { name: 'ECU / DME', category: 'electrical', platforms: 'R56,R55,R57,R58,R59', default_code: 'ECU-R56' },
    { name: 'Front Seat Left', category: 'interior', platforms: 'R56,R55,R57,R58,R59', default_code: 'SEAT-FL-R56' },
    { name: 'Front Seat Right', category: 'interior', platforms: 'R56,R55,R57,R58,R59', default_code: 'SEAT-FR-R56' },
    { name: 'Headlight Left', category: 'exterior', platforms: 'R56,R55,R57', default_code: 'HEADL-L-R56' },
    { name: 'Headlight Right', category: 'exterior', platforms: 'R56,R55,R57', default_code: 'HEADL-R-R56' },
    { name: 'Steering Wheel', category: 'interior', platforms: 'R56,R55,R57,R58,R59', default_code: 'STRWHL-R56' },
    { name: 'Instrument Cluster', category: 'electrical', platforms: 'R56,R55,R57,R58,R59', default_code: 'CLUSTER-R56' },
  ];

  let created = 0;
  for (const product of sampleProducts) {
    // Check if exists
    const existsRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'product.template', 'search',
        [[['default_code', '=', product.default_code]]],
        { limit: 1 },
      ]),
    });
    const existsText = await existsRes.text();

    if (!existsText.includes('<int>')) {
      await execute(uid, 'product.template', 'create', [{
        name: product.name,
        default_code: product.default_code,
        is_storable: true, // Newer Odoo uses is_storable instead of type='product'
        tracking: 'serial', // Track by serial number
        categ_id: miniPartsCategoryId,
        x_is_mini_part: true,
        x_part_category: product.category,
        x_platforms: product.platforms,
      }]);
      created++;
    }
  }
  console.log(`  Created ${created} sample products`);

  // ==================== 7. Create harvest automation using standard inventory ====================
  console.log('\n=== Creating standard inventory harvest automation ===');

  const harvestCode = `
# When dismantle item is harvested, create stock.lot and stock.move
record = records[0] if records else False

if record and record.x_harvest_status == 'harvested' and not record.x_lot_id:
    plan = record.x_plan_id
    vehicle = plan.x_vehicle_id if plan else False

    if vehicle and record.x_product_id:
        # Generate serial number
        donor_id = vehicle.x_donor_vehicle_id or 'UNKNOWN'
        donor_parts = donor_id.replace('/', '-')
        part_code = ''.join(c for c in (record.x_part_name or 'PART').upper() if c.isalnum())[:8]

        existing = env['stock.lot'].search_count([
            ('x_source_vehicle_id', '=', vehicle.id),
            ('product_id', '=', record.x_product_id.id),
        ])
        seq = str(existing + 1).zfill(2)
        serial = donor_parts + '-' + part_code + '-' + seq

        # Create lot/serial
        lot = env['stock.lot'].create({
            'name': serial,
            'product_id': record.x_product_id.id,
            'company_id': env.company.id,
            'x_source_vehicle_id': vehicle.id,
            'x_donor_id': vehicle.x_donor_vehicle_id or '',
            'x_dismantle_item_id': record.id,
            'x_platform': vehicle.x_platform_code or '',
            'x_year': vehicle.x_year or 0,
            'x_color': vehicle.x_exterior_color or '',
            'x_condition': record.x_actual_condition or 'B',
            'x_harvest_date': fields.Datetime.now(),
            'x_harvested_by': env.user.id,
        })

        # Link lot to dismantle item
        record.write({'x_lot_id': lot.id})

        # TODO: Create stock.move to move product into inventory location
        # This requires proper warehouse setup
`;

  const itemModelId = await getModelId('x_dismantle_item');
  if (itemModelId) {
    const actionId = await execute(uid, 'ir.actions.server', 'create', [{
      name: 'Create Stock Lot on Harvest',
      model_id: itemModelId,
      state: 'code',
      code: harvestCode,
    }]);

    await execute(uid, 'base.automation', 'create', [{
      name: 'Create Stock Lot on Harvest',
      model_id: itemModelId,
      trigger: 'on_write',
      filter_pre_domain: '[["x_harvest_status", "!=", "harvested"]]',
      filter_domain: '[["x_harvest_status", "=", "harvested"], ["x_lot_id", "=", False], ["x_product_id", "!=", False]]',
      action_server_ids: [[6, 0, [actionId]]],
      active: true,
    }]);
    console.log('  Created harvest automation');
  }

  console.log('\n=== Standard Inventory Integration Complete ===');
  console.log('\nNew structure:');
  console.log('  product.template - Reusable part definitions (e.g., "R56 Hood")');
  console.log('  stock.lot - Unique serial for each physical unit');
  console.log('  stock.quant - Inventory by location (standard Odoo)');
  console.log('  stock.move - Movement history (standard Odoo)');
  console.log('\nCustom fields added:');
  console.log('  stock.lot: x_source_vehicle_id, x_donor_id, x_platform, x_condition, etc.');
  console.log('  product.template: x_is_mini_part, x_part_category, x_platforms');
  console.log('  x_dismantle_item: x_product_id, x_lot_id');
  console.log('\nWorkflow:');
  console.log('  1. Create product templates for each part type');
  console.log('  2. Link dismantle item to product');
  console.log('  3. On harvest, stock.lot created with serial number');
  console.log('  4. Standard Odoo inventory operations handle the rest');
}

main().catch(console.error);
