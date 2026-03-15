/**
 * Set up inspection status workflow on fleet.vehicle
 *
 * Workflow:
 * arrived → inspection_pending → inspected → dismantling → parts_listed → closed
 *
 * Rules:
 * - Cannot move to "dismantling" without at least one inspection
 * - Auto-set to "inspection_pending" when inspection is created
 * - Auto-set to "inspected" when inspection is completed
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

async function main() {
  console.log('Setting up inspection status workflow...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get model IDs
  const vehicleModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'fleet.vehicle']]],
      { limit: 1 },
    ]),
  });
  const vehicleModelId = parseInt((await vehicleModelRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  const inspectionModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'x_vehicle_inspection']]],
      { limit: 1 },
    ]),
  });
  const inspectionModelId = parseInt((await inspectionModelRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  console.log(`Vehicle model ID: ${vehicleModelId}`);
  console.log(`Inspection model ID: ${inspectionModelId}`);

  // 1. Update x_status field with new selection values
  console.log('\n=== Updating x_status field ===');

  // Find existing field
  const fieldRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model.fields', 'search',
      [[['model', '=', 'fleet.vehicle'], ['name', '=', 'x_status']]],
      { limit: 1 },
    ]),
  });
  const fieldId = parseInt((await fieldRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  if (fieldId) {
    // Update selection values
    const newSelection = '[("arrived","Arrived"),("inspection_pending","Inspection Pending"),("inspected","Inspected"),("dismantling","Dismantling"),("parts_listed","Parts Listed"),("closed","Closed")]';

    const updateRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'write',
        [[fieldId], { selection: newSelection }],
      ]),
    });

    const updateText = await updateRes.text();
    if (updateText.includes('true') || updateText.includes('1')) {
      console.log('Updated x_status selection values');
    } else {
      console.log('x_status field update may have failed - check Odoo');
    }
  }

  // 2. Add x_inspection_status field to track inspection completion
  console.log('\n=== Adding x_inspection_status field ===');

  const inspStatusCheck = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model.fields', 'search',
      [[['model', '=', 'fleet.vehicle'], ['name', '=', 'x_inspection_status']]],
      { limit: 1 },
    ]),
  });

  if (!(await inspStatusCheck.text()).includes('<int>')) {
    const createFieldRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'create',
        [{
          name: 'x_inspection_status',
          field_description: 'Inspection Status',
          ttype: 'selection',
          model_id: vehicleModelId,
          selection: '[("not_inspected","Not Inspected"),("pending","Pending"),("completed","Completed")]',
          help: 'Current inspection status',
        }],
      ]),
    });
    if ((await createFieldRes.text()).includes('<int>')) {
      console.log('Created x_inspection_status field');
    }
  } else {
    console.log('x_inspection_status already exists');
  }

  // 3. Add x_inspection_count computed-ish field (we'll update via automation)
  console.log('\n=== Adding x_inspection_count field ===');

  const inspCountCheck = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model.fields', 'search',
      [[['model', '=', 'fleet.vehicle'], ['name', '=', 'x_inspection_count']]],
      { limit: 1 },
    ]),
  });

  if (!(await inspCountCheck.text()).includes('<int>')) {
    const createCountRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'create',
        [{
          name: 'x_inspection_count',
          field_description: 'Inspection Count',
          ttype: 'integer',
          model_id: vehicleModelId,
          help: 'Number of inspections for this vehicle',
        }],
      ]),
    });
    if ((await createCountRes.text()).includes('<int>')) {
      console.log('Created x_inspection_count field');
    }
  } else {
    console.log('x_inspection_count already exists');
  }

  // 4. Create automation: When inspection is created, update vehicle status
  console.log('\n=== Creating inspection workflow automations ===');

  // Server action: Update vehicle when inspection created
  const inspectionCreatedAction = {
    name: 'Update Vehicle on Inspection Created',
    model_id: inspectionModelId,
    state: 'code',
    code: `
for record in records:
    if record.x_vehicle_id:
        vehicle = record.x_vehicle_id
        # Count inspections
        inspection_count = env['x_vehicle_inspection'].search_count([('x_vehicle_id', '=', vehicle.id)])
        vehicle.write({
            'x_inspection_count': inspection_count,
            'x_inspection_status': 'completed' if record.x_overall_condition else 'pending',
        })
        # Auto-advance status if still in arrived
        if vehicle.x_status == 'arrived':
            vehicle.write({'x_status': 'inspection_pending'})
        elif vehicle.x_status == 'inspection_pending' and record.x_overall_condition:
            vehicle.write({'x_status': 'inspected'})
`,
  };

  const actionRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.actions.server', 'create',
      [inspectionCreatedAction],
    ]),
  });
  const actionId = parseInt((await actionRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  if (actionId) {
    console.log(`Created server action (ID: ${actionId})`);

    // Create automation
    const automation = {
      name: 'Update Vehicle on Inspection',
      model_id: inspectionModelId,
      trigger: 'on_create_or_write',
      action_server_ids: [[6, 0, [actionId]]],
      active: true,
    };

    const autoRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'base.automation', 'create',
        [automation],
      ]),
    });

    if ((await autoRes.text()).includes('<int>')) {
      console.log('Created automation: Update Vehicle on Inspection');
    }
  }

  // 5. Create constraint: Prevent dismantling without inspection
  console.log('\n=== Creating dismantling constraint ===');

  const constraintAction = {
    name: 'Check Inspection Before Dismantling',
    model_id: vehicleModelId,
    state: 'code',
    code: `
for record in records:
    if record.x_status == 'dismantling':
        if not record.x_inspection_count or record.x_inspection_count == 0:
            raise UserError('Cannot start dismantling without at least one inspection. Please complete an inspection first.')
        if record.x_inspection_status != 'completed':
            raise UserError('Inspection must be completed before dismantling. Please fill in the overall condition on the inspection.')
`,
  };

  const constraintRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.actions.server', 'create',
      [constraintAction],
    ]),
  });
  const constraintActionId = parseInt((await constraintRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  if (constraintActionId) {
    console.log(`Created constraint action (ID: ${constraintActionId})`);

    const constraintAuto = {
      name: 'Enforce Inspection Before Dismantling',
      model_id: vehicleModelId,
      trigger: 'on_write',
      action_server_ids: [[6, 0, [constraintActionId]]],
      active: true,
    };

    const constraintAutoRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'base.automation', 'create',
        [constraintAuto],
      ]),
    });

    if ((await constraintAutoRes.text()).includes('<int>')) {
      console.log('Created automation: Enforce Inspection Before Dismantling');
    }
  }

  console.log('\n=== Workflow Setup Complete ===');
  console.log('\nStatus workflow:');
  console.log('  arrived → inspection_pending → inspected → dismantling → parts_listed → closed');
  console.log('\nAutomations:');
  console.log('  1. When inspection created/updated → updates vehicle inspection_count and status');
  console.log('  2. When vehicle set to "dismantling" → checks for completed inspection');
  console.log('\nFields added:');
  console.log('  - x_inspection_status: not_inspected | pending | completed');
  console.log('  - x_inspection_count: number of inspections');
}

main().catch(console.error);
