/**
 * Set up Odoo Dismantling System
 *
 * Models:
 * - x_dismantle_plan: Dismantling plan linked to vehicle
 * - x_dismantle_item: Individual parts to harvest
 * - x_dismantle_template: Platform-specific templates
 * - x_dismantle_template_item: Template items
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

  // Check for fault
  if (text.includes('<fault>')) {
    const faultMatch = text.match(/<string>([^<]+)<\/string>/);
    throw new Error(`Odoo error: ${faultMatch ? faultMatch[1] : 'Unknown'}`);
  }

  // Parse int
  const intMatch = text.match(/<int>(\d+)<\/int>/);
  if (intMatch) return parseInt(intMatch[1], 10);

  // Parse boolean
  const boolMatch = text.match(/<boolean>([01])<\/boolean>/);
  if (boolMatch) return boolMatch[1] === '1';

  return text;
}

async function createModel(uid: number, name: string, model: string): Promise<number> {
  // Check if exists
  const existing = await execute(uid, 'ir.model', 'search', [[['model', '=', model]]], { limit: 1 });
  if (typeof existing === 'number' || (typeof existing === 'string' && existing.includes('<int>'))) {
    const match = typeof existing === 'string' ? existing.match(/<int>(\d+)<\/int>/) : null;
    const id = match ? parseInt(match[1], 10) : existing;
    console.log(`  Model ${model} already exists (ID: ${id})`);
    return id;
  }

  const id = await execute(uid, 'ir.model', 'create', [{ name, model, state: 'manual' }]);
  console.log(`  Created model ${model} (ID: ${id})`);
  return id;
}

async function createField(uid: number, modelId: number, field: any): Promise<void> {
  // Check if exists
  const existing = await execute(uid, 'ir.model.fields', 'search', [
    [['name', '=', field.name], ['model_id', '=', modelId]]
  ], { limit: 1 });

  if (typeof existing === 'number' || (typeof existing === 'string' && existing.includes('<int>'))) {
    return; // Already exists
  }

  await execute(uid, 'ir.model.fields', 'create', [{ ...field, model_id: modelId }]);
  process.stdout.write('.');
}

async function main() {
  console.log('Setting up Odoo Dismantling System...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get fleet.vehicle model ID
  const vehicleModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'fleet.vehicle']]], { limit: 1 });
  console.log(`Fleet vehicle model ID: ${vehicleModelId}`);

  // ==================== 1. Create x_dismantle_template ====================
  console.log('\n=== Creating x_dismantle_template model ===');
  const templateModelId = await createModel(uid, 'Dismantling Template', 'x_dismantle_template');

  const templateFields = [
    { name: 'x_name', field_description: 'Template Name', ttype: 'char', required: true },
    { name: 'x_platform_code', field_description: 'Platform Code', ttype: 'selection',
      selection: '[("R50","R50"),("R52","R52"),("R53","R53"),("R55","R55"),("R56","R56"),("R57","R57"),("R58","R58"),("R59","R59"),("R60","R60"),("R61","R61"),("F54","F54"),("F55","F55"),("F56","F56"),("F57","F57")]' },
    { name: 'x_description', field_description: 'Description', ttype: 'text' },
    { name: 'x_active', field_description: 'Active', ttype: 'boolean' },
  ];

  console.log('  Creating fields');
  for (const field of templateFields) {
    await createField(uid, templateModelId, field);
  }
  console.log(' Done');

  // ==================== 2. Create x_dismantle_template_item ====================
  console.log('\n=== Creating x_dismantle_template_item model ===');
  const templateItemModelId = await createModel(uid, 'Dismantling Template Item', 'x_dismantle_template_item');

  const templateItemFields = [
    { name: 'x_template_id', field_description: 'Template', ttype: 'many2one', relation: 'x_dismantle_template', required: true, on_delete: 'cascade' },
    { name: 'x_part_category', field_description: 'Part Category', ttype: 'selection',
      selection: '[("engine","Engine"),("drivetrain","Drivetrain"),("electrical","Electrical"),("interior","Interior"),("exterior","Exterior"),("suspension","Suspension"),("cooling","Cooling"),("exhaust","Exhaust"),("fuel","Fuel System"),("other","Other")]' },
    { name: 'x_part_name', field_description: 'Part Name', ttype: 'char', required: true },
    { name: 'x_priority', field_description: 'Priority', ttype: 'selection',
      selection: '[("high","High"),("medium","Medium"),("low","Low")]' },
    { name: 'x_default_value', field_description: 'Default Value', ttype: 'float' },
    { name: 'x_sequence', field_description: 'Sequence', ttype: 'integer' },
    { name: 'x_inspection_field', field_description: 'Linked Inspection Field', ttype: 'char',
      help: 'Field name from inspection to check condition (e.g., x_engine_condition)' },
  ];

  console.log('  Creating fields');
  for (const field of templateItemFields) {
    await createField(uid, templateItemModelId, field);
  }
  console.log(' Done');

  // Add One2many on template
  await createField(uid, templateModelId, {
    name: 'x_item_ids',
    field_description: 'Template Items',
    ttype: 'one2many',
    relation: 'x_dismantle_template_item',
    relation_field: 'x_template_id',
  });

  // ==================== 3. Create x_dismantle_plan ====================
  console.log('\n=== Creating x_dismantle_plan model ===');
  const planModelId = await createModel(uid, 'Dismantling Plan', 'x_dismantle_plan');

  const planFields = [
    { name: 'x_name', field_description: 'Plan Reference', ttype: 'char' },
    { name: 'x_vehicle_id', field_description: 'Vehicle', ttype: 'many2one', relation: 'fleet.vehicle', required: true, on_delete: 'cascade' },
    { name: 'x_platform_code', field_description: 'Platform', ttype: 'char' },
    { name: 'x_inspection_id', field_description: 'Source Inspection', ttype: 'many2one', relation: 'x_vehicle_inspection' },
    { name: 'x_template_id', field_description: 'Template Used', ttype: 'many2one', relation: 'x_dismantle_template' },
    { name: 'x_status', field_description: 'Status', ttype: 'selection',
      selection: '[("draft","Draft"),("in_progress","In Progress"),("completed","Completed"),("cancelled","Cancelled")]' },
    { name: 'x_created_date', field_description: 'Created Date', ttype: 'date' },
    { name: 'x_start_date', field_description: 'Start Date', ttype: 'date' },
    { name: 'x_end_date', field_description: 'End Date', ttype: 'date' },
    { name: 'x_assigned_user_id', field_description: 'Assigned To', ttype: 'many2one', relation: 'res.users' },
    { name: 'x_total_expected_value', field_description: 'Total Expected Value', ttype: 'float' },
    { name: 'x_total_harvested_value', field_description: 'Total Harvested Value', ttype: 'float' },
    { name: 'x_items_total', field_description: 'Total Items', ttype: 'integer' },
    { name: 'x_items_harvested', field_description: 'Items Harvested', ttype: 'integer' },
    { name: 'x_items_pending', field_description: 'Items Pending', ttype: 'integer' },
    { name: 'x_notes', field_description: 'Notes', ttype: 'text' },
  ];

  console.log('  Creating fields');
  for (const field of planFields) {
    await createField(uid, planModelId, field);
  }
  console.log(' Done');

  // ==================== 4. Create x_dismantle_item ====================
  console.log('\n=== Creating x_dismantle_item model ===');
  const itemModelId = await createModel(uid, 'Dismantling Item', 'x_dismantle_item');

  const itemFields = [
    { name: 'x_plan_id', field_description: 'Dismantling Plan', ttype: 'many2one', relation: 'x_dismantle_plan', required: true, on_delete: 'cascade' },
    { name: 'x_part_category', field_description: 'Part Category', ttype: 'selection',
      selection: '[("engine","Engine"),("drivetrain","Drivetrain"),("electrical","Electrical"),("interior","Interior"),("exterior","Exterior"),("suspension","Suspension"),("cooling","Cooling"),("exhaust","Exhaust"),("fuel","Fuel System"),("other","Other")]' },
    { name: 'x_part_name', field_description: 'Part Name', ttype: 'char', required: true },
    { name: 'x_priority', field_description: 'Priority', ttype: 'selection',
      selection: '[("high","High"),("medium","Medium"),("low","Low")]' },
    { name: 'x_expected_condition', field_description: 'Expected Condition', ttype: 'selection',
      selection: '[("A","A - Excellent"),("B","B - Usable"),("C","C - Damaged"),("X","X - Scrap")]' },
    { name: 'x_actual_condition', field_description: 'Actual Condition', ttype: 'selection',
      selection: '[("A","A - Excellent"),("B","B - Usable"),("C","C - Damaged"),("X","X - Scrap")]' },
    { name: 'x_expected_value', field_description: 'Expected Value', ttype: 'float' },
    { name: 'x_actual_value', field_description: 'Actual Value', ttype: 'float' },
    { name: 'x_harvest_status', field_description: 'Harvest Status', ttype: 'selection',
      selection: '[("pending","Pending"),("harvested","Harvested"),("damaged","Damaged"),("skipped","Skipped")]' },
    { name: 'x_harvest_date', field_description: 'Harvest Date', ttype: 'datetime' },
    { name: 'x_harvested_by', field_description: 'Harvested By', ttype: 'many2one', relation: 'res.users' },
    { name: 'x_inventory_product_id', field_description: 'Inventory Product', ttype: 'many2one', relation: 'product.product' },
    { name: 'x_inventory_lot_id', field_description: 'Serial/Lot', ttype: 'char' },
    { name: 'x_storage_location', field_description: 'Storage Location', ttype: 'char' },
    { name: 'x_sequence', field_description: 'Sequence', ttype: 'integer' },
    { name: 'x_notes', field_description: 'Notes', ttype: 'text' },
  ];

  console.log('  Creating fields');
  for (const field of itemFields) {
    await createField(uid, itemModelId, field);
  }
  console.log(' Done');

  // Add One2many on plan
  await createField(uid, planModelId, {
    name: 'x_item_ids',
    field_description: 'Dismantling Items',
    ttype: 'one2many',
    relation: 'x_dismantle_item',
    relation_field: 'x_plan_id',
  });

  // ==================== 5. Add fields to fleet.vehicle ====================
  console.log('\n=== Adding fields to fleet.vehicle ===');

  const vehicleFields = [
    { name: 'x_dismantle_plan_ids', field_description: 'Dismantling Plans', ttype: 'one2many',
      relation: 'x_dismantle_plan', relation_field: 'x_vehicle_id' },
    { name: 'x_dismantle_plan_count', field_description: 'Plan Count', ttype: 'integer' },
    { name: 'x_harvested_parts_count', field_description: 'Harvested Parts', ttype: 'integer' },
    { name: 'x_expected_total_value', field_description: 'Expected Total Value', ttype: 'float' },
    { name: 'x_harvested_total_value', field_description: 'Harvested Total Value', ttype: 'float' },
  ];

  for (const field of vehicleFields) {
    await createField(uid, vehicleModelId, field);
  }
  console.log('  Added vehicle fields');

  // ==================== 6. Create sequence for plan IDs ====================
  console.log('\n=== Creating sequence for plan IDs ===');

  const seqCheck = await execute(uid, 'ir.sequence', 'search', [[['code', '=', 'dismantle.plan']]], { limit: 1 });
  if (!(typeof seqCheck === 'number') && !(typeof seqCheck === 'string' && seqCheck.includes('<int>'))) {
    await execute(uid, 'ir.sequence', 'create', [{
      name: 'Dismantling Plan',
      code: 'dismantle.plan',
      prefix: 'DIS/%(range_year)s/',
      padding: 5,
      use_date_range: true,
    }]);
    console.log('  Created dismantle.plan sequence');
  } else {
    console.log('  Sequence already exists');
  }

  // ==================== 7. Create views ====================
  console.log('\n=== Creating views ===');

  // Plan tree view
  await execute(uid, 'ir.ui.view', 'create', [{
    name: 'x_dismantle_plan.tree',
    model: 'x_dismantle_plan',
    type: 'tree',
    arch: `<?xml version="1.0"?>
<tree string="Dismantling Plans">
  <field name="x_name"/>
  <field name="x_vehicle_id"/>
  <field name="x_platform_code"/>
  <field name="x_status"/>
  <field name="x_items_harvested"/>
  <field name="x_items_total"/>
  <field name="x_total_expected_value"/>
  <field name="x_assigned_user_id"/>
</tree>`,
  }]);

  // Plan form view
  await execute(uid, 'ir.ui.view', 'create', [{
    name: 'x_dismantle_plan.form',
    model: 'x_dismantle_plan',
    type: 'form',
    arch: `<?xml version="1.0"?>
<form string="Dismantling Plan">
  <header>
    <field name="x_status" widget="statusbar" statusbar_visible="draft,in_progress,completed"/>
  </header>
  <sheet>
    <div class="oe_title">
      <h1><field name="x_name"/></h1>
    </div>
    <group>
      <group string="Vehicle Info">
        <field name="x_vehicle_id"/>
        <field name="x_platform_code"/>
        <field name="x_inspection_id"/>
        <field name="x_template_id"/>
      </group>
      <group string="Assignment">
        <field name="x_assigned_user_id"/>
        <field name="x_created_date"/>
        <field name="x_start_date"/>
        <field name="x_end_date"/>
      </group>
    </group>
    <group>
      <group string="Progress">
        <field name="x_items_total"/>
        <field name="x_items_harvested"/>
        <field name="x_items_pending"/>
      </group>
      <group string="Value">
        <field name="x_total_expected_value"/>
        <field name="x_total_harvested_value"/>
      </group>
    </group>
    <notebook>
      <page string="Items">
        <field name="x_item_ids">
          <tree editable="bottom">
            <field name="x_sequence" widget="handle"/>
            <field name="x_part_category"/>
            <field name="x_part_name"/>
            <field name="x_priority"/>
            <field name="x_expected_condition"/>
            <field name="x_expected_value"/>
            <field name="x_harvest_status"/>
            <field name="x_actual_condition"/>
            <field name="x_storage_location"/>
          </tree>
        </field>
      </page>
      <page string="Notes">
        <field name="x_notes"/>
      </page>
    </notebook>
  </sheet>
</form>`,
  }]);

  // Item tree view
  await execute(uid, 'ir.ui.view', 'create', [{
    name: 'x_dismantle_item.tree',
    model: 'x_dismantle_item',
    type: 'tree',
    arch: `<?xml version="1.0"?>
<tree string="Dismantling Items">
  <field name="x_plan_id"/>
  <field name="x_part_category"/>
  <field name="x_part_name"/>
  <field name="x_priority"/>
  <field name="x_expected_condition"/>
  <field name="x_harvest_status"/>
  <field name="x_storage_location"/>
</tree>`,
  }]);

  // Template tree view
  await execute(uid, 'ir.ui.view', 'create', [{
    name: 'x_dismantle_template.tree',
    model: 'x_dismantle_template',
    type: 'tree',
    arch: `<?xml version="1.0"?>
<tree string="Dismantling Templates">
  <field name="x_name"/>
  <field name="x_platform_code"/>
  <field name="x_active"/>
</tree>`,
  }]);

  // Template form view
  await execute(uid, 'ir.ui.view', 'create', [{
    name: 'x_dismantle_template.form',
    model: 'x_dismantle_template',
    type: 'form',
    arch: `<?xml version="1.0"?>
<form string="Dismantling Template">
  <sheet>
    <group>
      <field name="x_name"/>
      <field name="x_platform_code"/>
      <field name="x_active"/>
    </group>
    <field name="x_description"/>
    <field name="x_item_ids">
      <tree editable="bottom">
        <field name="x_sequence" widget="handle"/>
        <field name="x_part_category"/>
        <field name="x_part_name"/>
        <field name="x_priority"/>
        <field name="x_default_value"/>
        <field name="x_inspection_field"/>
      </tree>
    </field>
  </sheet>
</form>`,
  }]);

  console.log('  Created views');

  // ==================== 8. Create menu items ====================
  console.log('\n=== Creating menu items ===');

  // Get Fleet menu ID
  const fleetMenuId = await execute(uid, 'ir.ui.menu', 'search', [[['name', '=', 'Fleet']]], { limit: 1 });

  // Create actions
  const planActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Dismantling Plans',
    res_model: 'x_dismantle_plan',
    type: 'ir.actions.act_window',
    view_mode: 'tree,form',
  }]);

  const templateActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Dismantling Templates',
    res_model: 'x_dismantle_template',
    type: 'ir.actions.act_window',
    view_mode: 'tree,form',
  }]);

  const itemActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'All Dismantling Items',
    res_model: 'x_dismantle_item',
    type: 'ir.actions.act_window',
    view_mode: 'tree,form',
  }]);

  // Create menus
  await execute(uid, 'ir.ui.menu', 'create', [{
    name: 'Dismantling Plans',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${planActionId}`,
    sequence: 10,
  }]);

  await execute(uid, 'ir.ui.menu', 'create', [{
    name: 'Dismantling Items',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${itemActionId}`,
    sequence: 11,
  }]);

  await execute(uid, 'ir.ui.menu', 'create', [{
    name: 'Dismantling Templates',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${templateActionId}`,
    sequence: 50,
  }]);

  console.log('  Created menus');

  console.log('\n=== Setup Complete ===');
  console.log('\nModels created:');
  console.log('  - x_dismantle_template (with x_dismantle_template_item)');
  console.log('  - x_dismantle_plan (with x_dismantle_item)');
  console.log('\nMenus added to Fleet:');
  console.log('  - Dismantling Plans');
  console.log('  - Dismantling Items');
  console.log('  - Dismantling Templates');
  console.log('\nNext: Run setup-odoo-dismantling-templates.ts to populate platform templates');
}

main().catch(console.error);
