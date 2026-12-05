// Clubhouse IQ Starter: the catalogs every club starts from.
// Equipment type names match the full Clubhouse IQ (Pro/Plant) app, so a
// club's records carry straight over when it upgrades.

const EQUIPMENT_TYPES = [
  { name: 'Air handling unit (AHU)', prefix: 'AHU' },
  { name: 'Rooftop / package unit', prefix: 'RTU' },
  { name: 'Split system / air handler', prefix: 'SS' },
  { name: 'Ductless mini-split', prefix: 'MS' },
  { name: 'VRF / VRV', prefix: 'VRF' },
  { name: 'Fan coil unit (hot / chilled water)', prefix: 'FCU' },
  { name: 'Water-source heat pump', prefix: 'HP' },
  { name: 'Chiller', prefix: 'CH' },
  { name: 'Boiler (loop heat)', prefix: 'BLR' },
  { name: 'Cooling tower / fluid cooler', prefix: 'CT' },
  { name: 'Loop / condenser pump', prefix: 'P' },
  { name: 'Water heater', prefix: 'WH' },
  { name: 'Exhaust fan', prefix: 'EF' },
  { name: 'Walk-in cooler / freezer', prefix: 'WI' },
  { name: 'Ice machine', prefix: 'ICE' },
  { name: 'Kitchen equipment', prefix: 'KE' },
  { name: 'Pool equipment', prefix: 'POOL' },
  { name: 'Generator', prefix: 'GEN' },
  { name: 'Elevator / lift', prefix: 'ELV' },
  { name: 'Electrical panel / switchgear', prefix: 'EP' },
  { name: 'Plumbing fixture / backflow', prefix: 'PL' },
  { name: 'Irrigation / well pump', prefix: 'IRR' },
  { name: 'Building controls / BAS', prefix: 'BAS' },
  { name: 'Other', prefix: 'EQ' }
];

// Buildings most clubs have. The setup wizard offers these as checkboxes.
const BUILDING_TEMPLATES = [
  'Clubhouse', 'Golf Shop', 'Cart Barn', 'Maintenance Shop', 'Pool House',
  'Tennis Center', 'Fitness Center', 'Grill / Snack Bar', 'Halfway House',
  'Event Pavilion', 'Central Plant', 'Youth Center', 'Locker Rooms', 'Guest Cottages'
];

// Standard PM by equipment type: [title, every N days, checklist]
const PM_TEMPLATES = {
  'Air handling unit (AHU)': [
    ['Filter change', 90, 'Shut unit down\nReplace filters, note size and count\nCheck filter rack seals\nRecord date on filter frame'],
    ['Belt and bearing check', 180, 'Inspect belt wear and tension\nLube bearings if fitted\nCheck sheave alignment\nCheck drain pan and trap']
  ],
  'Rooftop / package unit': [
    ['Filter change', 90, 'Replace filters\nCheck condensate drain\nCheck belt if fitted'],
    ['Seasonal service', 182, 'Clean condenser coil\nCheck refrigerant pressures and amps\nCheck economizer operation\nInspect heat section before winter']
  ],
  'Split system / air handler': [
    ['Filter change', 90, 'Replace filter\nClear condensate drain\nCheck float switch']
  ],
  'Ductless mini-split': [
    ['Clean filters and coil', 90, 'Wash filters\nCheck indoor coil and blower wheel\nFlush condensate line\nCheck outdoor coil']
  ],
  'VRF / VRV': [
    ['Indoor unit filters', 90, 'Clean filters on each indoor unit\nCheck drain pumps'],
    ['Outdoor unit service', 182, 'Clean condenser coils\nReview error history on controller\nCheck operating pressures']
  ],
  'Fan coil unit (hot / chilled water)': [
    ['Filter change', 90, 'Replace filter\nCheck drain pan\nCheck valve operation']
  ],
  'Water-source heat pump': [
    ['Filter change', 90, 'Replace filter\nCheck condensate\nCheck water flow and hose kit']
  ],
  'Chiller': [
    ['Monthly check', 30, 'Record leaving and entering water temps\nRecord pressures and amps\nCheck oil level\nReview alarm history'],
    ['Annual service', 365, 'Contractor annual inspection\nOil analysis\nTube cleaning as needed']
  ],
  'Boiler (loop heat)': [
    ['Monthly check', 30, 'Test low water cutoff\nCheck pressure and temperature\nInspect flue and burner flame'],
    ['Annual combustion service', 365, 'Combustion analysis\nClean burner\nCheck safeties\nState inspection certificate current']
  ],
  'Cooling tower / fluid cooler': [
    ['Monthly inspection', 30, 'Check basin level and makeup valve\nInspect fill and drift eliminators\nCheck fan belt and bearings\nCheck water treatment'],
    ['Spring startup', 365, 'Clean basin\nInspect fill\nService fan motor and gearbox\nRestart treatment']
  ],
  'Loop / condenser pump': [
    ['Pump inspection', 90, 'Check seal for leaks\nCheck bearings, noise and vibration\nRecord suction and discharge pressure\nRotate lead and lag']
  ],
  'Water heater': [
    ['Flush and inspect', 182, 'Flush tank\nTest T&P valve\nCheck anode (annual)\nCheck flue and burner']
  ],
  'Exhaust fan': [
    ['Fan inspection', 182, 'Check belt and bearings\nClean wheel and housing\nCheck damper operation']
  ],
  'Walk-in cooler / freezer': [
    ['Monthly check', 30, 'Clean condenser coil\nCheck door gaskets and heaters\nCheck evaporator drain\nVerify box temperature']
  ],
  'Ice machine': [
    ['Clean and sanitize', 90, 'Run cleaning cycle\nSanitize bin and chute\nReplace water filter if due\nClean condenser']
  ],
  'Kitchen equipment': [
    ['Quarterly check', 90, 'Inspect gas connections and controls\nCheck thermostats\nClean filters and vents']
  ],
  'Pool equipment': [
    ['Weekly check', 7, 'Check pump and filter pressure\nCheck chemical feeders\nInspect heater\nLog readings'],
    ['Opening / closing', 182, 'Seasonal open or close\nService pumps and heater']
  ],
  'Generator': [
    ['Monthly run', 30, 'Run under load 30 minutes\nCheck oil, coolant and battery\nRecord hours'],
    ['Annual service', 365, 'Contractor service\nLoad bank test if due\nTransfer switch test']
  ],
  'Elevator / lift': [
    ['Monthly owner check', 30, 'Test emergency phone\nCheck cab lights and door edges\nState certificate posted and current']
  ],
  'Electrical panel / switchgear': [
    ['Annual inspection', 365, 'Infrared scan\nCheck labeling\nClear access space']
  ],
  'Plumbing fixture / backflow': [
    ['Annual backflow test', 365, 'Certified tester\nFile report with the water utility']
  ],
  'Irrigation / well pump': [
    ['Seasonal service', 182, 'Check pressure and amps\nInspect controls\nCheck for leaks']
  ]
};

// The upgrade ladder. Starter is this app. Pro and Plant run on the full
// Clubhouse IQ app (the one built at the Country Club of Little Rock), which
// a club moves to when it upgrades. "demo" is the screen in the showcase app
// each feature opens on.
const TIERS = [
  {
    key: 'starter', name: 'Starter', tagline: 'Get the shop organized',
    price: '$99/mo', priceYear: 'or $990/yr, 2 months free',
    features: [
      'Buildings and an equipment registry with tags',
      'Work orders with photos, notes and sign-off',
      'Staff request page with QR signs, no login needed',
      'Recurring preventive maintenance that opens its own work orders',
      'Your club name, logo and colors',
      'English and Spanish',
      'Up to 10 users and 250 assets'
    ]
  },
  {
    key: 'pro', name: 'Pro', tagline: 'Run maintenance like a program',
    price: '$249/mo', priceYear: 'or $2,490/yr, 2 months free',
    features: [
      { t: 'AI diagnosis that knows your equipment and its history', demo: 'diagnose' },
      { t: 'Data plate scanner and live video troubleshooting', demo: 'record' },
      { t: 'PM with readings, normal ranges, rounds, QR tags and parts kits', demo: 'work' },
      { t: 'Life safety program and fire marshal binder', demo: 'lifesafety' },
      { t: 'Kitchen temperature logs and inspector binder', demo: 'kitchen' },
      { t: 'Parts, vendors, insurance and contract tracking', demo: 'parts' },
      { t: '10-year capital plan and monthly board report', demo: 'capital' },
      { t: 'Unlimited users and assets', demo: '' }
    ]
  },
  {
    key: 'plant', name: 'Plant', tagline: 'Catch it before anyone feels it',
    price: 'By consultation', priceYear: 'Priced to your building system',
    story: 'A boiler went down on a weekend. The alarm hit the tech\'s phone, he opened a work order from the alarm, and the crew had it running again before anyone in the clubhouse noticed the temperature dropping.',
    features: [
      { t: 'Your building automation system (BAS) feeds the app live', demo: 'plant' },
      { t: 'Boiler, chiller, tower and pump alarms on your phone, day or night', demo: 'plant' },
      { t: 'Turn any alarm into a work order with one tap', demo: 'plant' },
      { t: 'Air handler, fan coil and zone readings with trends', demo: 'plant' },
      { t: 'Remote setpoint and damper control', demo: 'plant' },
      { t: '3D property map and floor plans with live temperatures', demo: 'map' },
      { t: 'We survey your BAS and install the gateway on site', demo: '' }
    ]
  }
];

const LIMITS = { users: 10, assets: 250, buildings: 25 };

module.exports = { EQUIPMENT_TYPES, BUILDING_TEMPLATES, PM_TEMPLATES, TIERS, LIMITS };
