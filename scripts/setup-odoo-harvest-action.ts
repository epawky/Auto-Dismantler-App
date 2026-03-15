/**
 * Set up Harvest Part action on dismantle items
 *
 * Creates:
 * - "Harvest Part" button on each dismantle item
 * - Opens inventory part form with prefilled data from vehicle
 * - Generates serial number automatically
 * - Links back to dismantle item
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

async function main() {
  console.log('Setting up Harvest Part action...\n');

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
  const itemModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'x_dismantle_item']]],
      { limit: 1 },
    ]),
  });
  const itemModelId = parseInt((await itemModelRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  const partModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'x_inventory_part']]],
      { limit: 1 },
    ]),
  });
  const partModelId = parseInt((await partModelRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  console.log(`Dismantle Item model ID: ${itemModelId}`);
  console.log(`Inventory Part model ID: ${partModelId}`);

  // ==================== 1. Create Server Action for Harvest ====================
  console.log('\n=== Creating Harvest Part server action ===');

  // This action creates the inventory part and opens the form for editing
  const harvestCode = `
# Generate serial number: DONOR_ID-PART_CODE-SEQ
# Example: MINI-26-014-HOOD-01

record = records[0] if records else False

if record:
    if record.x_harvest_status == 'harvested' and record.x_inventory_part_id:
        # Already harvested, open existing part
        action = {
            'type': 'ir.actions.act_window',
            'res_model': 'x_inventory_part',
            'res_id': record.x_inventory_part_id.id,
            'view_mode': 'form',
            'target': 'current',
        }
    else:
        # Get vehicle info from plan
        plan = record.x_plan_id
        vehicle = plan.x_vehicle_id if plan else False

        if not vehicle:
            raise UserError('No vehicle linked to this dismantling plan')

        # Generate part code from name (keep only alphanumeric, uppercase, max 8 chars)
        part_name = record.x_part_name or 'PART'
        part_code = ''.join(c for c in part_name.upper() if c.isalnum())[:8]

        # Get donor ID components
        donor_id = vehicle.x_donor_vehicle_id or ''
        donor_parts = donor_id.replace('/', '-') if donor_id else 'UNKNOWN'

        # Get sequence for this part type on this vehicle
        existing_count = env['x_inventory_part'].search_count([
            ('x_source_vehicle_id', '=', vehicle.id),
            ('x_part_type', '=', record.x_part_name),
        ])
        seq = str(existing_count + 1).zfill(2)

        # Build serial: MINI-26-014-HOOD-01
        serial = donor_parts + '-' + part_code + '-' + seq

        # Get default price from expected value
        price = record.x_expected_value or 0

        # Open create form with prefilled values
        action = {
            'type': 'ir.actions.act_window',
            'res_model': 'x_inventory_part',
            'view_mode': 'form',
            'target': 'current',
            'context': {
                'default_x_name': record.x_part_name,
                'default_x_serial': serial,
                'default_x_part_type': record.x_part_name,
                'default_x_category': record.x_part_category,
                'default_x_source_vehicle_id': vehicle.id,
                'default_x_donor_id': vehicle.x_donor_vehicle_id or '',
                'default_x_platform': vehicle.x_platform_code or '',
                'default_x_year': vehicle.x_year or 0,
                'default_x_color': vehicle.x_exterior_color or '',
                'default_x_vin': vehicle.vin_sn or '',
                'default_x_dismantle_item_id': record.id,
                'default_x_price': price,
                'default_x_cost': record.x_expected_value or 0,
                'default_x_status': 'available',
                'default_x_harvest_date': fields.Datetime.now(),
                'default_x_harvested_by': env.user.id,
            },
        }
`;

  const harvestActionId = await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Harvest Part',
    model_id: itemModelId,
    state: 'code',
    code: harvestCode,
    binding_model_id: itemModelId,
    binding_type: 'action',
  }]);
  console.log(`  Created Harvest Part action (ID: ${harvestActionId})`);

  // ==================== 2. Create Quick Harvest Action (One-Click) ====================
  console.log('\n=== Creating Quick Harvest action ===');

  const quickHarvestCode = `
# Quick harvest - creates inventory part directly without opening form

for record in records:
    if record.x_harvest_status == 'harvested':
        continue  # Skip already harvested

    plan = record.x_plan_id
    vehicle = plan.x_vehicle_id if plan else False

    if not vehicle:
        continue

    # Generate part code (keep only alphanumeric, uppercase, max 8 chars)
    part_name = record.x_part_name or 'PART'
    part_code = ''.join(c for c in part_name.upper() if c.isalnum())[:8]

    # Get donor ID components
    donor_id = vehicle.x_donor_vehicle_id or ''
    donor_parts = donor_id.replace('/', '-') if donor_id else 'UNKNOWN'

    # Get sequence
    existing_count = env['x_inventory_part'].search_count([
        ('x_source_vehicle_id', '=', vehicle.id),
        ('x_part_type', '=', record.x_part_name),
    ])
    seq = str(existing_count + 1).zfill(2)

    # Build serial
    serial = donor_parts + '-' + part_code + '-' + seq

    # Create inventory part
    part = env['x_inventory_part'].create({
        'x_name': record.x_part_name,
        'x_serial': serial,
        'x_part_type': record.x_part_name,
        'x_category': record.x_part_category,
        'x_source_vehicle_id': vehicle.id,
        'x_donor_id': vehicle.x_donor_vehicle_id or '',
        'x_platform': vehicle.x_platform_code or '',
        'x_year': vehicle.x_year or 0,
        'x_color': vehicle.x_exterior_color or '',
        'x_vin': vehicle.vin_sn or '',
        'x_dismantle_item_id': record.id,
        'x_price': record.x_expected_value or 0,
        'x_cost': record.x_expected_value or 0,
        'x_condition': record.x_expected_condition or 'B',
        'x_status': 'available',
        'x_harvest_date': fields.Datetime.now(),
        'x_harvested_by': env.user.id,
    })

    # Update dismantle item
    record.write({
        'x_harvest_status': 'harvested',
        'x_harvest_date': fields.Datetime.now(),
        'x_harvested_by': env.user.id,
        'x_inventory_part_id': part.id,
        'x_actual_condition': record.x_expected_condition or 'B',
    })
`;

  const quickHarvestActionId = await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Quick Harvest',
    model_id: itemModelId,
    state: 'code',
    code: quickHarvestCode,
    binding_model_id: itemModelId,
    binding_type: 'action',
  }]);
  console.log(`  Created Quick Harvest action (ID: ${quickHarvestActionId})`);

  // ==================== 3. Create Mark as Damaged/Skipped Actions ====================
  console.log('\n=== Creating status change actions ===');

  const damagedCode = `
for record in records:
    record.write({
        'x_harvest_status': 'damaged',
        'x_harvest_date': fields.Datetime.now(),
        'x_harvested_by': env.user.id,
    })
`;

  const skippedCode = `
for record in records:
    record.write({
        'x_harvest_status': 'skipped',
        'x_harvest_date': fields.Datetime.now(),
        'x_harvested_by': env.user.id,
    })
`;

  await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Mark as Damaged',
    model_id: itemModelId,
    state: 'code',
    code: damagedCode,
    binding_model_id: itemModelId,
    binding_type: 'action',
  }]);
  console.log('  Created Mark as Damaged action');

  await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Mark as Skipped',
    model_id: itemModelId,
    state: 'code',
    code: skippedCode,
    binding_model_id: itemModelId,
    binding_type: 'action',
  }]);
  console.log('  Created Mark as Skipped action');

  // ==================== 4. Create automation to link inventory part back ====================
  console.log('\n=== Creating inventory linkback automation ===');

  const linkbackCode = `
# When inventory part is created with a dismantle_item_id, update the item
for record in records:
    if record.x_dismantle_item_id and not record.x_dismantle_item_id.x_inventory_part_id:
        record.x_dismantle_item_id.write({
            'x_harvest_status': 'harvested',
            'x_harvest_date': record.x_harvest_date or fields.Datetime.now(),
            'x_harvested_by': record.x_harvested_by.id if record.x_harvested_by else env.user.id,
            'x_inventory_part_id': record.id,
            'x_actual_condition': record.x_condition or 'B',
            'x_actual_value': record.x_price or 0,
        })

        # Update plan counts
        plan = record.x_dismantle_item_id.x_plan_id
        if plan:
            harvested = env['x_dismantle_item'].search_count([
                ('x_plan_id', '=', plan.id),
                ('x_harvest_status', '=', 'harvested')
            ])
            pending = env['x_dismantle_item'].search_count([
                ('x_plan_id', '=', plan.id),
                ('x_harvest_status', '=', 'pending')
            ])
            harvested_value = sum(env['x_dismantle_item'].search([
                ('x_plan_id', '=', plan.id),
                ('x_harvest_status', '=', 'harvested')
            ]).mapped(lambda i: i.x_actual_value or i.x_expected_value or 0))

            plan.write({
                'x_items_harvested': harvested,
                'x_items_pending': pending,
                'x_total_harvested_value': harvested_value,
            })

            # Update vehicle
            if plan.x_vehicle_id:
                plan.x_vehicle_id.write({
                    'x_harvested_parts_count': harvested,
                    'x_harvested_total_value': harvested_value,
                })
`;

  const linkbackActionId = await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Link Inventory Part to Dismantle Item',
    model_id: partModelId,
    state: 'code',
    code: linkbackCode,
  }]);

  await execute(uid, 'base.automation', 'create', [{
    name: 'Link Inventory to Dismantle Item',
    model_id: partModelId,
    trigger: 'on_create',
    action_server_ids: [[6, 0, [linkbackActionId]]],
    active: true,
  }]);
  console.log('  Created linkback automation');

  // ==================== 5. Update dismantle item list view with Harvest button ====================
  console.log('\n=== Updating dismantle item views ===');

  // Get existing list view
  const existingViewRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.view', 'search',
      [[['model', '=', 'x_dismantle_item'], ['type', '=', 'list']]],
      { limit: 1 },
    ]),
  });
  const existingViewId = parseInt((await existingViewRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  if (existingViewId) {
    // Update the view to include button
    await execute(uid, 'ir.ui.view', 'write', [[existingViewId], {
      arch: `<?xml version="1.0"?>
<list string="Dismantling Items" editable="bottom">
  <field name="x_sequence" widget="handle"/>
  <field name="x_part_category"/>
  <field name="x_part_name"/>
  <field name="x_priority"/>
  <field name="x_expected_condition"/>
  <field name="x_expected_value"/>
  <field name="x_harvest_status" decoration-success="x_harvest_status == 'harvested'" decoration-danger="x_harvest_status == 'damaged'" decoration-muted="x_harvest_status == 'skipped'"/>
  <field name="x_actual_condition"/>
  <field name="x_storage_location"/>
  <field name="x_inventory_part_id"/>
  <button name="${harvestActionId}" type="action" string="Harvest" class="btn-primary" invisible="x_harvest_status != 'pending'"/>
</list>`,
    }]);
    console.log('  Updated list view with Harvest button');
  }

  // ==================== 6. Add smart button for Inventory Parts on vehicle ====================
  console.log('\n=== Adding Inventory Parts smart button ===');

  const inventoryButtonActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Inventory Parts',
    res_model: 'x_inventory_part',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
    domain: "[('x_source_vehicle_id', '=', active_id)]",
    context: "{'default_x_source_vehicle_id': active_id}",
  }]);
  console.log(`  Created inventory button action (ID: ${inventoryButtonActionId})`);

  // Get vehicle form view
  const vehicleViewRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.view', 'search',
      [[['model', '=', 'fleet.vehicle'], ['type', '=', 'form']]],
      { limit: 1, order: 'priority' },
    ]),
  });
  const vehicleViewId = parseInt((await vehicleViewRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  if (vehicleViewId) {
    // Add x_inventory_parts_count field if not exists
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

    // Check if field exists
    const fieldCheckRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'search',
        [[['model_id', '=', vehicleModelId], ['name', '=', 'x_inventory_parts_count']]],
        { limit: 1 },
      ]),
    });
    const fieldCheckText = await fieldCheckRes.text();

    if (!fieldCheckText.includes('<int>')) {
      await execute(uid, 'ir.model.fields', 'create', [{
        name: 'x_inventory_parts_count',
        field_description: 'Inventory Parts Count',
        ttype: 'integer',
        model_id: vehicleModelId,
      }]);
    }

    // Create inherited view with inventory button
    await execute(uid, 'ir.ui.view', 'create', [{
      name: 'fleet.vehicle.form.inventory.buttons',
      model: 'fleet.vehicle',
      type: 'form',
      inherit_id: vehicleViewId,
      priority: 25,
      arch: `<?xml version="1.0"?>
<form position="inside">
  <xpath expr="//div[hasclass('oe_button_box')]" position="inside">
    <button name="${inventoryButtonActionId}" type="action" class="oe_stat_button" icon="fa-archive">
      <field name="x_inventory_parts_count" widget="statinfo" string="Inventory"/>
    </button>
  </xpath>
</form>`,
    }]);
    console.log('  Added Inventory Parts smart button');
  }

  // ==================== 7. Create automation to update inventory count ====================
  console.log('\n=== Creating inventory count automation ===');

  const countCode = `
# Update vehicle inventory parts count when part is created
for record in records:
    if record.x_source_vehicle_id:
        count = env['x_inventory_part'].search_count([
            ('x_source_vehicle_id', '=', record.x_source_vehicle_id.id)
        ])
        record.x_source_vehicle_id.write({
            'x_inventory_parts_count': count,
        })
`;

  const countActionId = await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Update Vehicle Inventory Count',
    model_id: partModelId,
    state: 'code',
    code: countCode,
  }]);

  await execute(uid, 'base.automation', 'create', [{
    name: 'Update Vehicle Inventory Count',
    model_id: partModelId,
    trigger: 'on_create_or_write',
    action_server_ids: [[6, 0, [countActionId]]],
    active: true,
  }]);
  console.log('  Created inventory count automation');

  console.log('\n=== Harvest Action Setup Complete ===');
  console.log('\nActions available on Dismantle Items:');
  console.log('  - Harvest Part: Opens form with prefilled vehicle data');
  console.log('  - Quick Harvest: One-click harvest with default values');
  console.log('  - Mark as Damaged: Set status to damaged');
  console.log('  - Mark as Skipped: Set status to skipped');
  console.log('\nSerial number format: DONOR-ID-PARTCODE-SEQ');
  console.log('  Example: MINI-26-014-HOOD-01');
  console.log('\nSmart buttons on Vehicle:');
  console.log('  - Inventory: Shows all inventory parts from this vehicle');
}

main().catch(console.error);
