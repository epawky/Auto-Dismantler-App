/**
 * Create Odoo vehicle.inspection model linked to fleet.vehicle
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

const GRADE_SELECTION = '[("A","A - Excellent"),("B","B - Usable"),("C","C - Damaged"),("X","X - Scrap")]';

async function main() {
  console.log('Creating x_vehicle_inspection model in Odoo...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Check if model already exists
  const checkModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'x_vehicle_inspection']]],
      { limit: 1 },
    ]),
  });
  const checkModelText = await checkModelRes.text();
  let modelId: number;

  if (checkModelText.includes('<int>')) {
    modelId = parseInt(checkModelText.match(/<int>(\d+)<\/int>/)?.[1] || '0');
    console.log(`Model x_vehicle_inspection already exists (ID: ${modelId})`);
  } else {
    // Create the model
    const model = {
      name: 'Vehicle Inspection',
      model: 'x_vehicle_inspection',
      state: 'manual',
    };

    const createModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model', 'create',
        [model],
      ]),
    });
    const createModelText = await createModelRes.text();
    const modelIdMatch = createModelText.match(/<int>(\d+)<\/int>/);

    if (!modelIdMatch) {
      console.log('Failed to create model:', createModelText);
      return;
    }
    modelId = parseInt(modelIdMatch[1]);
    console.log(`Created model x_vehicle_inspection (ID: ${modelId})`);
  }

  // Get fleet.vehicle model ID for the relation
  const fleetModelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'fleet.vehicle']]],
      { limit: 1 },
    ]),
  });
  const fleetModelId = parseInt((await fleetModelRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');

  // Define all fields for the inspection model
  const fields = [
    // === LINK TO VEHICLE ===
    { name: 'x_vehicle_id', field_description: 'Vehicle', ttype: 'many2one', relation: 'fleet.vehicle', model_id: modelId, required: true, help: 'Link to donor vehicle' },
    { name: 'x_name', field_description: 'Inspection Reference', ttype: 'char', model_id: modelId, help: 'Auto-generated inspection reference' },
    { name: 'x_date', field_description: 'Inspection Date', ttype: 'date', model_id: modelId, help: 'Date of inspection' },
    { name: 'x_inspector', field_description: 'Inspector', ttype: 'many2one', relation: 'res.users', model_id: modelId, help: 'User who performed the inspection' },

    // === BASIC CONDITION OVERVIEW ===
    { name: 'x_overall_condition', field_description: 'Overall Condition', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION, help: 'Overall vehicle condition grade' },
    { name: 'x_drivable', field_description: 'Drivable', ttype: 'boolean', model_id: modelId, help: 'Can the vehicle be driven?' },
    { name: 'x_airbags_deployed', field_description: 'Airbags Deployed', ttype: 'boolean', model_id: modelId, help: 'Have airbags been deployed?' },
    { name: 'x_water_damage', field_description: 'Water Damage', ttype: 'boolean', model_id: modelId, help: 'Evidence of water/flood damage?' },
    { name: 'x_frame_damage', field_description: 'Frame Damage', ttype: 'boolean', model_id: modelId, help: 'Structural frame damage?' },
    { name: 'x_fire_damage', field_description: 'Fire Damage', ttype: 'boolean', model_id: modelId, help: 'Evidence of fire damage?' },

    // === ENGINE / DRIVETRAIN ===
    { name: 'x_engine_runs', field_description: 'Engine Runs', ttype: 'boolean', model_id: modelId, help: 'Does the engine start and run?' },
    { name: 'x_engine_noise', field_description: 'Engine Noise', ttype: 'selection', model_id: modelId, selection: '[("none","None"),("minor","Minor Noise"),("moderate","Moderate Noise"),("severe","Severe Noise/Knock")]', help: 'Engine noise level' },
    { name: 'x_engine_condition', field_description: 'Engine Condition', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION, help: 'Engine overall condition' },
    { name: 'x_turbo_present', field_description: 'Turbo Present', ttype: 'boolean', model_id: modelId, help: 'Is turbocharger present?' },
    { name: 'x_turbo_condition', field_description: 'Turbo Condition', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION, help: 'Turbocharger condition' },
    { name: 'x_transmission_condition', field_description: 'Transmission Condition', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION, help: 'Transmission condition' },

    // === EXTERIOR PANELS ===
    { name: 'x_hood_condition', field_description: 'Hood', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_front_bumper_condition', field_description: 'Front Bumper', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_rear_bumper_condition', field_description: 'Rear Bumper', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_fender_fl', field_description: 'Fender FL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_fender_fr', field_description: 'Fender FR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_door_fl', field_description: 'Door FL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_door_fr', field_description: 'Door FR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_door_rl', field_description: 'Door RL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_door_rr', field_description: 'Door RR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_quarter_rl', field_description: 'Quarter Panel RL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_quarter_rr', field_description: 'Quarter Panel RR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_roof', field_description: 'Roof', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_trunk', field_description: 'Trunk/Hatch', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_windshield', field_description: 'Windshield', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_rear_glass', field_description: 'Rear Glass', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_side_glass', field_description: 'Side Glass', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },

    // === INTERIOR ===
    { name: 'x_seat_fl', field_description: 'Seat FL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_seat_fr', field_description: 'Seat FR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_seat_rear', field_description: 'Rear Seats', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_dash', field_description: 'Dashboard', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_steering_wheel', field_description: 'Steering Wheel', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_center_console', field_description: 'Center Console', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_headliner', field_description: 'Headliner', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_carpet', field_description: 'Carpet', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_door_panels', field_description: 'Door Panels', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_radio_present', field_description: 'Radio Present', ttype: 'boolean', model_id: modelId },

    // === ELECTRONICS ===
    { name: 'x_ecu_present', field_description: 'ECU Present', ttype: 'boolean', model_id: modelId },
    { name: 'x_ecu_condition', field_description: 'ECU Condition', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_cluster', field_description: 'Instrument Cluster', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_infotainment', field_description: 'Infotainment', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_hvac', field_description: 'HVAC', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },

    // === SUSPENSION / WHEELS ===
    { name: 'x_suspension_fl', field_description: 'Suspension FL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_suspension_fr', field_description: 'Suspension FR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_suspension_rl', field_description: 'Suspension RL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_suspension_rr', field_description: 'Suspension RR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_wheel_fl', field_description: 'Wheel FL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_wheel_fr', field_description: 'Wheel FR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_wheel_rl', field_description: 'Wheel RL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_wheel_rr', field_description: 'Wheel RR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_tire_fl', field_description: 'Tire FL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_tire_fr', field_description: 'Tire FR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_tire_rl', field_description: 'Tire RL', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },
    { name: 'x_tire_rr', field_description: 'Tire RR', ttype: 'selection', model_id: modelId, selection: GRADE_SELECTION },

    // === NOTES ===
    { name: 'x_notes', field_description: 'Inspection Notes', ttype: 'text', model_id: modelId, help: 'Additional inspection notes' },
  ];

  let created = 0;
  let existing = 0;

  console.log('\nCreating fields...');

  for (const field of fields) {
    // Check if exists
    const checkRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'search',
        [[['name', '=', field.name], ['model_id', '=', modelId]]],
        { limit: 1 },
      ]),
    });

    if ((await checkRes.text()).includes('<int>')) {
      existing++;
      continue;
    }

    // Create field
    const createRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'create',
        [field],
      ]),
    });

    if ((await createRes.text()).includes('<int>')) {
      created++;
      process.stdout.write('.');
    }
  }

  console.log(`\n\nCreated ${created} fields`);
  if (existing > 0) console.log(`${existing} fields already existed`);

  // Now add One2many field on fleet.vehicle to link back
  console.log('\nAdding inspection link to fleet.vehicle...');

  const fleetFieldCheck = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model.fields', 'search',
      [[['name', '=', 'x_inspection_ids'], ['model_id', '=', fleetModelId]]],
      { limit: 1 },
    ]),
  });

  if (!(await fleetFieldCheck.text()).includes('<int>')) {
    const linkField = {
      name: 'x_inspection_ids',
      field_description: 'Inspections',
      ttype: 'one2many',
      relation: 'x_vehicle_inspection',
      relation_field: 'x_vehicle_id',
      model_id: fleetModelId,
      help: 'Inspection records for this vehicle',
    };

    const linkRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'create',
        [linkField],
      ]),
    });

    if ((await linkRes.text()).includes('<int>')) {
      console.log('Created x_inspection_ids on fleet.vehicle');
    }
  } else {
    console.log('x_inspection_ids already exists on fleet.vehicle');
  }

  console.log('\n=== Setup Complete ===');
  console.log('\nModel: x_vehicle_inspection');
  console.log('Linked to: fleet.vehicle via x_vehicle_id (many2one)');
  console.log('Reverse link: fleet.vehicle.x_inspection_ids (one2many)');
  console.log('\nGrade scale: A (Excellent) | B (Usable) | C (Damaged) | X (Scrap)');
  console.log('\nNext steps:');
  console.log('1. Go to Settings > Technical > Models');
  console.log('2. Find "Vehicle Inspection" and create menu/views via Odoo Studio');
  console.log('3. Add x_inspection_ids to fleet.vehicle form as a tab');
}

main().catch(console.error);
