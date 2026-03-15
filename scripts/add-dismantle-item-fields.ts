/**
 * Add missing fields to x_dismantle_item
 *
 * Fields to add:
 * - x_vehicle_id (related from plan)
 * - x_part_code (internal reference)
 * - x_qty_planned (default 1)
 * - x_qty_harvested
 * - x_lot_id (many2one to stock.lot)
 * - x_stock_move_id (many2one to stock.move)
 * - x_source_vehicle_id (related from plan)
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

async function createFieldIfNotExists(uid: number, modelId: number, field: any): Promise<boolean> {
  const existing = await execute(uid, 'ir.model.fields', 'search', [
    [['model_id', '=', modelId], ['name', '=', field.name]]
  ], { limit: 1 });

  if (existing) {
    console.log(`  Field ${field.name} already exists`);
    return false;
  }

  await execute(uid, 'ir.model.fields', 'create', [{ ...field, model_id: modelId }]);
  console.log(`  Created field ${field.name}`);
  return true;
}

async function main() {
  console.log('Adding missing fields to x_dismantle_item...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get x_dismantle_item model ID
  const itemModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'x_dismantle_item']]], { limit: 1 });
  console.log(`Dismantle item model ID: ${itemModelId}`);

  if (!itemModelId) {
    console.log('Error: x_dismantle_item model not found');
    return;
  }

  // Fields to add
  const fieldsToAdd = [
    // Part code (internal reference like HOOD, TURBO, ECU)
    {
      name: 'x_part_code',
      field_description: 'Part Code',
      ttype: 'char',
    },
    // Quantity planned (default 1 for unique parts)
    {
      name: 'x_qty_planned',
      field_description: 'Qty Planned',
      ttype: 'integer',
    },
    // Quantity harvested
    {
      name: 'x_qty_harvested',
      field_description: 'Qty Harvested',
      ttype: 'integer',
    },
    // Link to stock.lot (the actual serial/lot created on harvest)
    {
      name: 'x_lot_id',
      field_description: 'Lot/Serial',
      ttype: 'many2one',
      relation: 'stock.lot',
      on_delete: 'set null',
    },
    // Link to stock.move (inventory movement)
    {
      name: 'x_stock_move_id',
      field_description: 'Stock Move',
      ttype: 'many2one',
      relation: 'stock.move',
      on_delete: 'set null',
    },
    // Related vehicle from plan (for easy access)
    {
      name: 'x_vehicle_id',
      field_description: 'Vehicle',
      ttype: 'many2one',
      relation: 'fleet.vehicle',
      related: 'x_plan_id.x_vehicle_id',
      readonly: true,
      store: true,
    },
    // Link to product.template (the part type)
    {
      name: 'x_product_id',
      field_description: 'Product',
      ttype: 'many2one',
      relation: 'product.template',
      on_delete: 'set null',
    },
  ];

  console.log('\nCreating fields...');
  for (const field of fieldsToAdd) {
    try {
      await createFieldIfNotExists(uid, itemModelId, field);
    } catch (e) {
      console.log(`  Error creating ${field.name}: ${e}`);
    }
  }

  // Set default qty_planned = 1 for existing records
  console.log('\nSetting default qty_planned = 1 for existing items...');
  try {
    const itemIds = await execute(uid, 'x_dismantle_item', 'search', [[['x_qty_planned', '=', false]]]);
    if (Array.isArray(itemIds) && itemIds.length > 0) {
      await execute(uid, 'x_dismantle_item', 'write', [itemIds, { x_qty_planned: 1 }]);
      console.log(`  Updated ${itemIds.length} items`);
    } else if (typeof itemIds === 'number') {
      await execute(uid, 'x_dismantle_item', 'write', [[itemIds], { x_qty_planned: 1 }]);
      console.log(`  Updated 1 item`);
    } else {
      console.log('  No items need updating');
    }
  } catch (e) {
    console.log(`  Could not update existing items: ${e}`);
  }

  console.log('\n=== Done ===');
  console.log('\nx_dismantle_item (plan.line) now has:');
  console.log('  - x_plan_id (many2one → x_dismantle_plan)');
  console.log('  - x_vehicle_id (related → fleet.vehicle)');
  console.log('  - x_product_id (many2one → product.template)');
  console.log('  - x_part_code (char)');
  console.log('  - x_part_name (char)');
  console.log('  - x_qty_planned (integer, default 1)');
  console.log('  - x_qty_harvested (integer)');
  console.log('  - x_expected_condition / x_actual_condition (A/B/C/D/X)');
  console.log('  - x_harvest_status (pending/harvested/damaged/skipped)');
  console.log('  - x_lot_id (many2one → stock.lot)');
  console.log('  - x_stock_move_id (many2one → stock.move)');
}

main().catch(console.error);
