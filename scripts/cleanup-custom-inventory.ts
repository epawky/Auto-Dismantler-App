/**
 * Remove custom x_inventory_part model and switch to standard stock system
 *
 * This script:
 * 1. Removes x_inventory_part model
 * 2. Removes x_warehouse_location model (use stock.location instead)
 * 3. Cleans up related menu items and actions
 * 4. Updates automations to use stock.lot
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

  // Parse array of ints
  if (text.includes('<array>')) {
    const matches = text.matchAll(/<int>(\d+)<\/int>/g);
    const ids = [];
    for (const match of matches) {
      ids.push(parseInt(match[1], 10));
    }
    if (ids.length > 0) return ids;
  }

  if (text.includes('<boolean>1</boolean>') || text.includes('True')) return true;

  return text;
}

async function main() {
  console.log('Cleaning up custom inventory models...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // ==================== 1. Remove menu items ====================
  console.log('\n=== Removing custom menu items ===');

  const menusToRemove = ['Inventory Parts', 'Warehouse Locations'];
  for (const menuName of menusToRemove) {
    try {
      const menuIds = await execute(uid, 'ir.ui.menu', 'search', [[['name', '=', menuName]]]);
      if (Array.isArray(menuIds) && menuIds.length > 0) {
        await execute(uid, 'ir.ui.menu', 'unlink', [menuIds]);
        console.log(`  Removed menu: ${menuName}`);
      }
    } catch (e) {
      console.log(`  Could not remove menu ${menuName}: ${e}`);
    }
  }

  // ==================== 2. Remove actions ====================
  console.log('\n=== Removing custom actions ===');

  const actionsToRemove = ['Inventory Parts', 'Warehouse Locations'];
  for (const actionName of actionsToRemove) {
    try {
      const actionIds = await execute(uid, 'ir.actions.act_window', 'search', [[['name', '=', actionName], ['res_model', 'in', ['x_inventory_part', 'x_warehouse_location']]]]);
      if (Array.isArray(actionIds) && actionIds.length > 0) {
        await execute(uid, 'ir.actions.act_window', 'unlink', [actionIds]);
        console.log(`  Removed action: ${actionName}`);
      }
    } catch (e) {
      console.log(`  Could not remove action ${actionName}: ${e}`);
    }
  }

  // ==================== 3. Remove automations related to x_inventory_part ====================
  console.log('\n=== Removing custom automations ===');

  try {
    const partModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'x_inventory_part']]], { limit: 1 });
    if (partModelId) {
      const autoIds = await execute(uid, 'base.automation', 'search', [[['model_id', '=', partModelId]]]);
      if (Array.isArray(autoIds) && autoIds.length > 0) {
        await execute(uid, 'base.automation', 'unlink', [autoIds]);
        console.log(`  Removed ${autoIds.length} automations for x_inventory_part`);
      }
    }
  } catch (e) {
    console.log(`  Could not remove automations: ${e}`);
  }

  // ==================== 4. Remove server actions ====================
  console.log('\n=== Removing custom server actions ===');

  const serverActionsToRemove = [
    'Link Inventory Part to Dismantle Item',
    'Update Vehicle Inventory Count',
  ];

  for (const actionName of serverActionsToRemove) {
    try {
      const actionIds = await execute(uid, 'ir.actions.server', 'search', [[['name', '=', actionName]]]);
      if (Array.isArray(actionIds) && actionIds.length > 0) {
        await execute(uid, 'ir.actions.server', 'unlink', [actionIds]);
        console.log(`  Removed server action: ${actionName}`);
      }
    } catch (e) {
      console.log(`  Could not remove action ${actionName}: ${e}`);
    }
  }

  // ==================== 5. Remove views ====================
  console.log('\n=== Removing custom views ===');

  for (const model of ['x_inventory_part', 'x_warehouse_location']) {
    try {
      const viewIds = await execute(uid, 'ir.ui.view', 'search', [[['model', '=', model]]]);
      if (Array.isArray(viewIds) && viewIds.length > 0) {
        await execute(uid, 'ir.ui.view', 'unlink', [viewIds]);
        console.log(`  Removed ${viewIds.length} views for ${model}`);
      }
    } catch (e) {
      console.log(`  Could not remove views for ${model}: ${e}`);
    }
  }

  // ==================== 6. Remove access rights ====================
  console.log('\n=== Removing access rights ===');

  for (const model of ['x_inventory_part', 'x_warehouse_location']) {
    try {
      const modelId = await execute(uid, 'ir.model', 'search', [[['model', '=', model]]], { limit: 1 });
      if (modelId) {
        const accessIds = await execute(uid, 'ir.model.access', 'search', [[['model_id', '=', modelId]]]);
        if (Array.isArray(accessIds) && accessIds.length > 0) {
          await execute(uid, 'ir.model.access', 'unlink', [accessIds]);
          console.log(`  Removed access rights for ${model}`);
        }
      }
    } catch (e) {
      console.log(`  Could not remove access rights for ${model}: ${e}`);
    }
  }

  // ==================== 7. Remove the custom models ====================
  console.log('\n=== Removing custom models ===');

  // First delete any data in the models
  for (const model of ['x_inventory_part', 'x_warehouse_location']) {
    try {
      const recordIds = await execute(uid, model, 'search', [[]]);
      if (Array.isArray(recordIds) && recordIds.length > 0) {
        await execute(uid, model, 'unlink', [recordIds]);
        console.log(`  Deleted ${recordIds.length} records from ${model}`);
      }
    } catch (e) {
      // Model might not exist
    }
  }

  // Now delete the models
  for (const model of ['x_inventory_part', 'x_warehouse_location']) {
    try {
      const modelId = await execute(uid, 'ir.model', 'search', [[['model', '=', model]]], { limit: 1 });
      if (modelId) {
        // First remove all fields
        const fieldIds = await execute(uid, 'ir.model.fields', 'search', [[['model_id', '=', modelId]]]);
        if (Array.isArray(fieldIds) && fieldIds.length > 0) {
          // Can't delete required system fields, just delete custom ones
          for (const fieldId of fieldIds) {
            try {
              await execute(uid, 'ir.model.fields', 'unlink', [[fieldId]]);
            } catch (e) {
              // Skip fields that can't be deleted
            }
          }
        }

        // Delete the model
        try {
          await execute(uid, 'ir.model', 'unlink', [[modelId]]);
          console.log(`  Deleted model: ${model}`);
        } catch (e) {
          console.log(`  Could not delete model ${model} (may have dependencies)`);
        }
      }
    } catch (e) {
      console.log(`  Error handling ${model}: ${e}`);
    }
  }

  // ==================== 8. Remove field from dismantle_item ====================
  console.log('\n=== Cleaning up x_dismantle_item ===');

  try {
    const itemModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'x_dismantle_item']]], { limit: 1 });
    if (itemModelId) {
      // Remove x_inventory_part_id field
      const fieldId = await execute(uid, 'ir.model.fields', 'search', [
        [['model_id', '=', itemModelId], ['name', '=', 'x_inventory_part_id']]
      ], { limit: 1 });
      if (fieldId) {
        await execute(uid, 'ir.model.fields', 'unlink', [[fieldId]]);
        console.log('  Removed x_inventory_part_id field from x_dismantle_item');
      }
    }
  } catch (e) {
    console.log(`  Could not clean up x_dismantle_item: ${e}`);
  }

  // ==================== 9. Remove fields from vehicle ====================
  console.log('\n=== Cleaning up fleet.vehicle ===');

  try {
    const vehicleModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'fleet.vehicle']]], { limit: 1 });
    if (vehicleModelId) {
      const fieldsToRemove = ['x_inventory_part_ids', 'x_inventory_parts_count'];
      for (const fieldName of fieldsToRemove) {
        const fieldId = await execute(uid, 'ir.model.fields', 'search', [
          [['model_id', '=', vehicleModelId], ['name', '=', fieldName]]
        ], { limit: 1 });
        if (fieldId) {
          try {
            await execute(uid, 'ir.model.fields', 'unlink', [[fieldId]]);
            console.log(`  Removed ${fieldName} from fleet.vehicle`);
          } catch (e) {
            // May have dependencies
          }
        }
      }
    }
  } catch (e) {
    console.log(`  Could not clean up fleet.vehicle: ${e}`);
  }

  console.log('\n=== Cleanup Complete ===');
  console.log('\nNow using standard Odoo stock system:');
  console.log('  - product.template / product.product for part types');
  console.log('  - stock.lot for unique serial numbers');
  console.log('  - stock.quant for inventory quantities');
  console.log('  - stock.location for warehouse locations');
}

main().catch(console.error);
