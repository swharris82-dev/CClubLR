// Showcase AI: scripted answers for the public demo so prospects can try
// written diagnosis, the equipment brief, the plate reader and live video
// with no AI key and no cost. Used only when SHOWCASE_BRAND=1 and no AI key
// is set; add GEMINI_API_KEY to the showcase service and the real AI takes over.
const { db, getOrCreateUnit, unitFull } = require('./db');

const pick = (text, unitType) => {
  const s = (String(text || '') + ' ' + String(unitType || '')).toLowerCase();
  if (/boiler|no heat|pilot|flame|ignit|lockout|hot water/.test(s)) return 'boiler';
  if (/chiller|chilled|surge|oil pressure|optiview|york/.test(s)) return 'chiller';
  if (/walk-?in|cooler|freezer|box temp/.test(s)) return 'walkin';
  if (/ice/.test(s)) return 'ice';
  return 'air';
};

const TRIAGE = {
  boiler: {
    priority: 'same-day', priority_reason: 'The clubhouse loses heat if the second boiler also trips.',
    first_move: 'Read the fault on the boiler display and write it down before you reset anything.',
    causes: [
      { cause: 'Dirty or worn flame sensor', odds: '40%', why: 'Lockouts that clear on reset and come back within a day usually trace to a weak flame signal.', check: 'Pull the flame rod, clean it with a fine abrasive pad, and read the flame signal on the control after relight.' },
      { cause: 'Low gas pressure at the valve', odds: '25%', why: 'Kitchen equipment and the second boiler firing at the same time can pull the supply down.', check: 'Manometer on the inlet tap, static and with both boilers firing, against the rating plate.' },
      { cause: 'Blocked condensate drain or trap', odds: '20%', why: 'A backed-up trap trips the condensate switch and looks like an ignition fault on many condensing boilers.', check: 'Pull the trap, flush it, and check the neutralizer for sludge.' },
      { cause: 'Igniter cracked or out of gap', odds: '15%', why: 'Repeated tries with no flame point to the igniter once gas pressure checks out.', check: 'Inspect the igniter for cracks and set the gap to the manual.' }
    ],
    truck_list: ['Manometer', 'Flame rod and gasket', 'Igniter', 'Fine abrasive pad', 'Multimeter with microamp range'],
    history_flags: ['Same boiler locked out twice in the last 30 days in this demo history.'],
    systemic_flag: 'If both boilers are locking out, look at gas supply or venting before either boiler.',
    safety: ['Shut the gas valve and lock out power before pulling the burner door.'],
    tenant_reply: 'One of the boilers tripped. The second one is carrying the clubhouse and we are on it now. You should not notice any change in temperature.'
  },
  chiller: {
    priority: 'emergency', priority_reason: 'The chiller carries the whole clubhouse in the cooling season.',
    first_move: 'Read the shutdown message and history on the chiller panel before resetting.',
    causes: [
      { cause: 'Low condenser water flow', odds: '35%', why: 'Flow switch trips follow a tower pump or strainer problem more often than a chiller fault.', check: 'Confirm the condenser pump is running and read the pressure drop across the condenser.' },
      { cause: 'Low chilled water temperature cutout', odds: '30%', why: 'Light load days with a low setpoint make the chiller short cycle.', check: 'Compare leaving chilled water temperature to the setpoint and the cutout.' },
      { cause: 'High condenser pressure', odds: '20%', why: 'A tower fan drive not following the BAS lets condenser water run hot.', check: 'Tower fan speed and condenser water supply temperature at the time of the trip.' },
      { cause: 'Oil pressure or oil temperature fault', odds: '15%', why: 'Shows up after repeated quick restarts.', check: 'Oil level, heater, and oil pressure history on the panel.' }
    ],
    truck_list: ['Pressure gauges', 'Strainer gasket', 'Clamp meter', 'Laptop with BAS access'],
    history_flags: [], systemic_flag: 'Check the tower and pumps before the chiller itself.',
    safety: ['Never bypass a flow switch to keep the chiller running.'],
    tenant_reply: 'The cooling system shut down and we are working on it now. Some rooms may warm up a few degrees over the next hour.'
  },
  walkin: {
    priority: 'emergency', priority_reason: 'Food safety. Product above 41°F has a clock on it.',
    first_move: 'Check the box temperature with a probe thermometer and tell the kitchen to move product if it is above 41°F.',
    causes: [
      { cause: 'Iced evaporator coil', odds: '35%', why: 'A stuck defrost or a door left open ices the coil and stops airflow.', check: 'Look at the coil for frost and confirm the evaporator fans are turning.' },
      { cause: 'Dirty condenser coil', odds: '25%', why: 'Kitchen grease and lint load condenser coils fast.', check: 'Inspect and clean the condenser, then read head pressure.' },
      { cause: 'Door gasket or heater failure', odds: '20%', why: 'Torn gaskets let warm, wet air in.', check: 'Dollar-bill test around the door and check the frame heater.' },
      { cause: 'Low refrigerant charge', odds: '20%', why: 'A slow leak shows as long run times and a slowly rising box temperature.', check: 'Suction pressure and superheat against the manufacturer chart.' }
    ],
    truck_list: ['Probe thermometer', 'Coil cleaner', 'Gauges', 'Door gasket'],
    history_flags: [], safety: ['Lock out power before working on the evaporator fans.'],
    tenant_reply: 'Maintenance is checking the walk-in now. Please keep the door closed. If the temperature is above 41°F we will help you move product.'
  },
  ice: {
    priority: 'normal', priority_reason: 'The bars can use the backup machine while this one is down.',
    first_move: 'Check the water supply and the error light on the control board.',
    causes: [
      { cause: 'Scale buildup', odds: '40%', why: 'Hard water scales the evaporator and slows harvest.', check: 'Look for scale on the evaporator and run a cleaning cycle.' },
      { cause: 'Water filter clogged', odds: '25%', why: 'Low water fill causes thin or no ice.', check: 'Check filter date and the fill time.' },
      { cause: 'Dirty condenser', odds: '20%', why: 'High head pressure stops freeze cycles.', check: 'Clean the condenser and check airflow.' },
      { cause: 'Harvest assist or bin switch fault', odds: '15%', why: 'Machine thinks the bin is full.', check: 'Test the bin switch and harvest operation.' }
    ],
    truck_list: ['Ice machine cleaner', 'Water filter', 'Coil brush'], history_flags: [], safety: [],
    tenant_reply: 'We are working on the ice machine. Please use the backup machine in the meantime.'
  },
  air: {
    priority: 'same-day', priority_reason: 'A room off temperature during events gets noticed fast.',
    first_move: 'Check the unit is running and read supply air temperature at the nearest diffuser.',
    causes: [
      { cause: 'Dirty filters', odds: '30%', why: 'Low airflow is the most common cause of comfort calls on air handlers.', check: 'Pull the filters and check pressure drop across the filter bank.' },
      { cause: 'Broken or slipping belt', odds: '25%', why: 'Older belt-drive units lose airflow without tripping anything.', check: 'Look at the belt and sheaves with the unit locked out.' },
      { cause: 'Chilled or hot water valve not opening', odds: '25%', why: 'A failed actuator leaves the coil off while the fan runs.', check: 'Command the valve from the BAS and watch the actuator move.' },
      { cause: 'Central plant supply problem', odds: '20%', why: 'If other units are complaining too, the problem is at the plant.', check: 'Check chilled and hot water supply temperatures at the plant.' }
    ],
    truck_list: ['Filters', 'Belt', 'Manometer', 'Thermometer'], history_flags: [],
    systemic_flag: 'If more than one room is off temperature, check the central plant first.',
    safety: ['Lock out the fan before checking belts.'],
    tenant_reply: 'We are checking the air handler for that room now and will update you within the hour.'
  }
};

const LIVE = {
  boiler: [
    ['ai', "I'm here. What are you looking at?"],
    ['tech', 'This boiler is locked out. Display says flame failure.'],
    ['ai', 'Got it. Before you reset it, scroll to the fault history. How many lockouts are listed for the last week?'],
    ['tech', 'Three. Same fault every time.'],
    ['ai', "Repeat flame failures usually mean a weak flame signal. Shut the gas, lock out power, and pull the burner door. Point the camera at the flame rod for me."],
    ['tech', "Okay, here's the rod."],
    ['ai', "I can see buildup on the rod. Clean it with a fine abrasive pad, not sandpaper. Check the insulator for cracks while it's out."],
    ['tech', "Cleaned it. Insulator looks good. Putting it back."],
    ['ai', 'Restore power and gas and reset the boiler. When it lights, read the flame signal on the display and compare it to the minimum in the manual.'],
    ['tech', "It lit. Flame signal's strong now."],
    ['ai', "Good. Let it run a full cycle and check it again tomorrow. If it drops off again, replace the rod. I'll write this up for the boiler's history."]
  ],
  chiller: [
    ['ai', "I'm here. What's the chiller showing?"],
    ['tech', 'Chiller shut down. Panel says low condenser water flow.'],
    ['ai', 'Before resetting, check the condenser water pump. Is it running?'],
    ['tech', "Pump's running but the pressure difference across the condenser looks low."],
    ['ai', 'That points to the strainer or the tower. Show me the condenser water strainer.'],
    ['tech', "Here's the strainer."],
    ['ai', 'Close the isolation valves and pull the basket. Tower debris clogs these after storms.'],
    ['tech', 'Yeah, it was packed with leaves. Cleaned and back in.'],
    ['ai', 'Open the valves, vent the air, and check the pressure difference again. If it looks normal, reset the chiller and watch it load up.'],
    ['tech', 'Flow is back. Chiller is starting.'],
    ['ai', "Good. Put a strainer check on the tower PM after storms. I'll write this up."]
  ],
  walkin: [
    ['ai', "I'm here. What's going on with the walk-in?"],
    ['tech', 'Kitchen says the walk-in is reading 46 degrees.'],
    ['ai', 'First, have them move anything that needs to stay below 41. Show me the evaporator coil.'],
    ['tech', "Here's the coil. It's iced over."],
    ['ai', "That's why it's warm. Check the evaporator fans. Are both turning?"],
    ['tech', 'One fan is not spinning.'],
    ['ai', 'A dead fan lets the coil ice up. Start a manual defrost and lock out power before you touch the fan. Check the motor for power and a free-spinning shaft.'],
    ['tech', 'Motor has power but the shaft is seized.'],
    ['ai', "Replace the fan motor. Match the voltage, rotation and wattage from its label. Keep the door shut until the box is back to temperature. I'll write this up."]
  ],
  ice: [
    ['ai', "I'm here. What's the ice machine doing?"],
    ['tech', 'Making thin ice and the bin is low.'],
    ['ai', 'Thin ice usually means low water or scale. Show me the evaporator.'],
    ['tech', "Here it is. There's white crust on it."],
    ['ai', "That's scale. Run the cleaning cycle with nickel-safe cleaner, then change the water filter."],
    ['tech', 'Cleaning cycle is running.'],
    ['ai', "After it finishes, sanitize, then watch one full harvest. I'll write this up."]
  ],
  air: [
    ['ai', "I'm here. What are you looking at?"],
    ['tech', 'Ballroom is warm. This is the air handler for that side.'],
    ['ai', 'Is the supply fan running? Show me the belt and the filters.'],
    ['tech', "Fan's running. Here are the filters."],
    ['ai', "Those filters are loaded. That alone can cut airflow a lot. Replace them and check the belt with the fan locked out."],
    ['tech', 'Belt is glazed and loose.'],
    ['ai', 'Replace the belt and set the tension to the manual. Then check that the chilled water valve opens when the BAS calls for cooling.'],
    ['tech', 'New filters and belt in. Valve is opening.'],
    ['ai', "Good. Check the supply air temperature in 15 minutes. I'll write this up."]
  ]
};

const SUMMARY = {
  boiler: { reported: 'Boiler locked out on flame failure, three times in a week.', diagnosis: 'Weak flame signal from a dirty flame rod.', work_performed: 'Cleaned the flame rod, checked the insulator, relit the boiler and confirmed a strong flame signal.', error_code: 'Flame failure', parts: '', follow_up: 'Recheck flame signal tomorrow. Replace the rod if lockouts return.', priority: 'same-day' },
  chiller: { reported: 'Chiller shut down on low condenser water flow.', diagnosis: 'Condenser water strainer clogged with tower debris.', work_performed: 'Isolated and cleaned the strainer, vented air, confirmed flow and restarted the chiller.', error_code: 'Low condenser water flow', parts: '', follow_up: 'Add a strainer check to the tower PM after storms.', priority: 'emergency' },
  walkin: { reported: 'Walk-in cooler reading 46°F.', diagnosis: 'Seized evaporator fan motor let the coil ice over.', work_performed: 'Moved product, started a manual defrost, found the seized fan motor.', error_code: '', parts: 'Evaporator fan motor', follow_up: 'Install the new motor and confirm the box holds below 41°F.', priority: 'emergency' },
  ice: { reported: 'Ice machine making thin ice.', diagnosis: 'Scale on the evaporator.', work_performed: 'Ran the cleaning cycle and changed the water filter.', error_code: '', parts: 'Water filter', follow_up: 'Sanitize and watch a full harvest.', priority: 'normal' },
  air: { reported: 'Ballroom warm.', diagnosis: 'Loaded filters and a loose, glazed belt cut airflow.', work_performed: 'Replaced filters and belt, set tension, confirmed the chilled water valve opens.', error_code: '', parts: 'Filters, belt', follow_up: 'Check supply air temperature in 15 minutes.', priority: 'same-day' }
};

function mount(app) {
  if (process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY) return false;
  const unitOf = apt => { try { return apt ? unitFull(getOrCreateUnit(apt).id) : null; } catch (e) { return null; } };
  app.post('/api/triage', (req, res) => {
    const { apt, report } = req.body || {};
    if (!report || !String(report).trim()) return res.status(400).json({ error: 'Describe the problem first' });
    const u = unitOf(apt);
    const t = JSON.parse(JSON.stringify(TRIAGE[pick(report, u && u.system_type)]));
    t.demo_note = 'Showcase demo: this is a sample answer. With your club on Pro, the AI reads your equipment, its history and the plant.';
    res.json({ triage: t });
  });
  app.post('/api/live/token', (req, res) => {
    const u = unitOf((req.body || {}).apt);
    const kind = pick((req.body || {}).note, u && u.system_type);
    res.json({ url: 'mock://live/' + kind, token: 'demo', setup: {}, minutes: 10, apt: u ? u.apt : null, mock: true, kind });
  });
  app.post('/api/live/summary', (req, res) => {
    const text = (req.body && req.body.transcript || []).map(l => l.text).join(' ');
    res.json({ summary: SUMMARY[pick(text)] });
  });
  app.get('/api/unit/:apt/brief', (req, res) => {
    const u = unitOf(req.params.apt);
    const kind = pick('', u && u.system_type);
    const b = {
      boiler: 'Two lockouts this month, both flame failure. Flame rod was last cleaned at the fall service. Check gas pressure with both boilers firing.',
      chiller: 'Running normally. Last two shutdowns were low condenser flow after storms. Tower strainer is the first thing to check.',
      walkin: 'Box has held 36 to 38°F. Condenser coil is due for cleaning. Door gasket was replaced last spring.',
      ice: 'Due for cleaning and a water filter. Thin ice reported once last month.',
      air: 'Filters due in 2 weeks. Belt replaced 9 months ago. Serves the ballroom and the main dining room.'
    }[kind];
    res.json({ brief: 'Demo brief: ' + b, cached: false, at: new Date().toISOString() });
  });
  app.post('/api/plate-read', (req, res) => res.json({ plate: {
    component: 'Air handler', manufacturer: 'Trane', model: 'MCCB010UA0C0', serial: 'K12345678', refrigerant: '', date: '2009-06',
    date_kind: 'manufactured', date_basis: 'Demo reading', electrical: '460V 3PH MCA 12.4 MOCP 20', capacity: '4,000 CFM',
    unreadable: [], confidence: 'high', demo: true } }));
  app.get('/api/ai/status', (req, res) => res.json({ ready: true, live: true, services: [{ id: 'gemini', name: 'Showcase demo AI', ok: true, configured: true, message: 'Scripted answers for the demo.' }] }));
  // The fake live connection runs in the browser: showcase-live.js.
  app.get('/showcase-live.js', (req, res) => res.type('js').send(CLIENT_JS(LIVE)));
  console.log('  Showcase AI: scripted demo answers (no AI key set)');
  return true;
}

// Browser side: a stand-in WebSocket that plays the scripted call, speaks the
// AI's lines, and a stand-in camera when the device has none.
const CLIENT_JS = scripts => `(function(){
const S=${JSON.stringify(scripts)};
const Real=window.WebSocket;
function Fake(url){
  this.readyState=0; this.url=url; const me=this;
  const kind=(String(url).split('mock://live/')[1]||'air').split('?')[0];
  this._lines=(S[kind]||S.air).slice(); this._t=[];
  setTimeout(()=>{me.readyState=1; me.onopen&&me.onopen({});},300);
}
Fake.prototype.send=function(raw){
  let m; try{m=JSON.parse(raw);}catch(e){return;}
  const me=this;
  if(m.setup){ setTimeout(()=>me._emit({setupComplete:{}}),700); return; }
  if(m.realtimeInput&&m.realtimeInput.text&&!me._started){ me._started=true; me._play(); return; }
  if(m.realtimeInput&&m.realtimeInput.text&&me._started){ me._say('ai',"In the demo I follow a set script. On Pro I'd answer that from your equipment and its history.",true); }
};
Fake.prototype._emit=function(o){ if(this.readyState===1&&this.onmessage) this.onmessage({data:JSON.stringify(o)}); };
Fake.prototype._say=function(who,text,now){
  const key=who==='ai'?'outputTranscription':'inputTranscription';
  const words=text.split(' '); let i=0; const me=this;
  const tick=()=>{ if(me.readyState!==1) return; if(i<words.length){ const sc={}; sc[key]={text:(i?' ':'')+words[i++]}; me._emit({serverContent:sc}); me._t.push(setTimeout(tick,who==='ai'?120:90)); } else me._emit({serverContent:{turnComplete:true}}); };
  if(who==='ai'&&window.speechSynthesis){ try{ const u=new SpeechSynthesisUtterance(text); u.rate=1.05; speechSynthesis.speak(u);}catch(e){} }
  tick(); return words.length*(who==='ai'?120:90);
};
Fake.prototype._play=function(){
  const me=this; let at=0;
  me._lines.forEach(([who,text])=>{ me._t.push(setTimeout(()=>me._say(who,text),at)); at+=text.split(' ').length*(who==='ai'?330:260)+1400; });
};
Fake.prototype.close=function(){ this.readyState=3; this._t.forEach(clearTimeout); try{speechSynthesis.cancel();}catch(e){} };
window.WebSocket=function(url,p){ return String(url).startsWith('mock://')?new Fake(url):new Real(url,p); };
window.WebSocket.prototype=Real.prototype; ['CONNECTING','OPEN','CLOSING','CLOSED'].forEach((k,i)=>window.WebSocket[k]=i);
// No camera (a laptop at a booth): show a drawn picture instead of failing.
if(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia){
  const real=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=async c=>{ try{ return await real(c); }catch(e){
    const cv=document.createElement('canvas'); cv.width=640; cv.height=360; const g=cv.getContext('2d'); let f=0;
    (function draw(){ g.fillStyle='#1b2433'; g.fillRect(0,0,640,360); g.fillStyle='#3a475c'; g.fillRect(170,70,300,220); g.fillStyle='#e9a23b';
      g.beginPath(); g.arc(320,180,34+6*Math.sin(f/8),0,7); g.fill(); g.fillStyle='#cfd8e3'; g.font='16px sans-serif'; g.fillText('Demo camera',268,320); f++; requestAnimationFrame(draw); })();
    const s=cv.captureStream(15);
    if(c&&c.audio){ try{ const ac=new AudioContext(); const d=ac.createMediaStreamDestination(); s.addTrack(d.stream.getAudioTracks()[0]); }catch(x){} }
    return s; } };
}
})();`;

module.exports = { mount };
