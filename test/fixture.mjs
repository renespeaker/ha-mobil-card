// Beispieldaten: ausgedachtes Haus in „Musterstadt“ (Namen, Orte, Preise und Zeiten erfunden).
export const NOW = new Date('2026-12-18T10:16:00+01:00');
const HOUR = 3600000;
const ymd = (x) => { const d = new Date(x); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const iso = (ms) => new Date(ms).toISOString();

const scene = (sky, ground, door) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="${sky}"/><rect y="120" width="320" height="60" fill="${ground}"/>${door ? '<rect x="130" y="30" width="60" height="110" fill="#2e3236"/><rect x="135" y="35" width="50" height="102" fill="#3d4348"/><circle cx="176" cy="88" r="3" fill="#c9b27a"/><rect x="40" y="40" width="44" height="60" fill="#56636b"/><rect x="236" y="40" width="44" height="60" fill="#56636b"/>' : ''}</svg>`)}`;

export const CONFIG = {
  theme: 'auto',
  people: ['person.anna', 'person.ben', 'person.carla', 'person.david'],
  door: {
    name: 'Haustür',
    camera: 'camera.haustuer',
    open: 'button.tuerstation_oeffnen',
    night: 'button.tuerstation_nachtsicht',
    light: 'light.eingang',
    doorbell: 'event.tuerstation_klingel',
  },
  cameras: [
    { name: 'Garten L', camera: 'camera.garten_links', motion: 'binary_sensor.garten_links_bewegung' },
    { name: 'Garten R', camera: 'camera.garten_rechts', motion: 'binary_sensor.garten_rechts_bewegung' },
  ],
  sensors: [
    { entity: 'binary_sensor.haustuer_kontakt', name: 'Haustür' },
    { entity: 'binary_sensor.terrassentuer_kontakt', name: 'Terrassentür' },
    { entity: 'binary_sensor.garagentor_kontakt', name: 'Garagentor' },
    { entity: 'binary_sensor.garten_links_bewegung', name: 'Garten links' },
  ],
  actions: [
    { name: 'Rollläden zu', icon: 'blind', service: 'cover.close_cover', target: { entity_id: 'all' } },
    { name: 'Rollläden auf', icon: 'blindup', service: 'cover.open_cover', target: { entity_id: 'all' } },
    { name: 'Alle Lichter aus', icon: 'off', service: 'light.turn_off', target: { entity_id: 'all' } },
    { name: 'Gartenlicht', icon: 'bulb', entity: 'light.garten' },
    { name: 'Abwesend', icon: 'away', entity: 'input_boolean.abwesend', wide: true },
  ],
  waste: [{ entity: 'sensor.abfall_gelbe_tonne', name: 'Gelbe Tonne' }, { entity: 'sensor.abfall_papier', name: 'Papier' }],
  waste_calendar: 'calendar.muell',
  fuel: { favorite: 'Lindenallee', fuel: 'e10', liters: 60, count: 3 },
  energy: { pv: 'sensor.pv_leistung', house: 'sensor.hausverbrauch', battery: 'sensor.speicher_ladestand', grid: 'sensor.netz_leistung' },
};

export function makeHass({ dark = false, open = false } = {}) {
  const t = NOW.getTime();
  const states = {};
  const entities = {};
  const add = (id, state, attributes = {}, changedAgo = 2 * HOUR, platform) => {
    states[id] = { entity_id: id, state: String(state), attributes, last_changed: iso(t - changedAgo), last_updated: iso(t - changedAgo) };
    if (platform) entities[id] = { entity_id: id, platform, ...(attributes._device ? { device_id: attributes._device } : {}) };
  };
  add('camera.haustuer', 'idle', { friendly_name: 'Haustür', entity_picture: scene('#7d8c96', '#5b5f5c', true) });
  add('camera.garten_links', 'idle', { entity_picture: scene('#8fa6b3', '#6d8a6a') });
  add('camera.garten_rechts', 'idle', { entity_picture: scene('#93aab6', '#62805f') });
  add('event.tuerstation_klingel', iso(t - 94 * 60000), { event_type: 'ring' });
  add('button.tuerstation_oeffnen', 'unknown');
  add('button.tuerstation_nachtsicht', 'unknown');
  add('light.eingang', 'off');
  add('light.garten', 'on', {}, 20 * 60000);
  add('input_boolean.abwesend', 'off');
  add('person.anna', 'home', { friendly_name: 'Anna' }, 3 * HOUR);
  add('person.ben', 'not_home', { friendly_name: 'Ben' }, 50 * 60000);
  add('person.carla', 'Schule', { friendly_name: 'Carla' }, 2.5 * HOUR);
  add('person.david', 'unknown', { friendly_name: 'David' });
  add('cover.wohnzimmer', 'open');
  add('binary_sensor.haustuer_kontakt', 'off', { device_class: 'door' }, 3 * HOUR);
  add('binary_sensor.terrassentuer_kontakt', open ? 'on' : 'off', { device_class: 'door' }, open ? 12 * 60000 : 5 * HOUR);
  add('binary_sensor.garagentor_kontakt', 'off', { device_class: 'garage_door' }, 9 * HOUR);
  add('binary_sensor.garten_links_bewegung', 'on', { device_class: 'motion' }, 60000);
  add('binary_sensor.garten_rechts_bewegung', 'off', { device_class: 'motion' }, 40 * 60000);
  add('sensor.abfall_gelbe_tonne', 'morgen', { daysTo: 1 });
  add('sensor.abfall_papier', 'in 6 Tagen');
  add('sensor.waschmaschine_programm_endzeit', iso(t + 4 * HOUR + 4 * 60000), { device_class: 'timestamp' });
  // Fahrzeit
  [['sensor.waze_home_schule', 'Waze Home Schule', 12, 3.1, 'Ringstraße', 12],
    ['sensor.waze_home_buero_home_buero', 'Waze Home Büro Home Büro', 23, 14.2, 'A7', 19],
    ['sensor.waze_home_flughafen', 'Waze Home Flughafen', 41, 31.5, 'A7', 30],
    ['sensor.waze_home_kreuz_nord_a7_a38', 'Waze Home Kreuz Nord (A7/A38)', 8, 6.4, 'A7', 8],
  ].forEach(([id, name, cur, km, route]) => add(id, cur, { friendly_name: name, unit_of_measurement: 'min', distance: km, route }, 5 * 60000, 'waze_travel_time'));
  // Tanken
  [['lindenallee', 'Q1', 'LINDENALLEE', '4', 1.689, true], ['hauptstr', 'ARAL', 'HAUPTSTR.', '12', 1.659, true], ['ring', 'SHELL', 'RINGSTR.', '1', 1.699, true], ['nacht', 'JET', 'BAHNHOFSTR.', '7', 1.629, false]]
    .forEach(([k, brand, street, nr, p, op]) => {
      add(`sensor.tankstelle_${k}_super_e10`, p, { brand, street, house_number: nr, fuel_type: 'e10', _device: k }, HOUR, 'tankerkoenig');
      add(`binary_sensor.tankstelle_${k}_status`, op ? 'on' : 'off', { _device: k }, HOUR, 'tankerkoenig');
    });
  // Wetter
  add('weather.musterstadt', 'partlycloudy', { temperature: 6.2, apparent_temperature: 3.1 });
  const fc = Array.from({ length: 14 }, (_, i) => ({ datetime: iso(t - (t % HOUR) + i * HOUR), temperature: 6 + Math.sin(i / 3) * 2, precipitation: [0, 0, 0, 0.2, 0.8, 1.4, 0.9, 0.3, 0, 0, 0, 0, 0, 0][i], condition: 'cloudy' }));
  // Kalender
  add('calendar.familie', 'off', { friendly_name: 'Familie' });
  add('calendar.arbeit', 'off', { friendly_name: 'Arbeit' });
  add('calendar.muell', 'on', { friendly_name: 'Müll' });
  const day = (n, h, m = 0) => { const d = new Date(t); d.setDate(d.getDate() + n); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const cal = {
    'calendar.familie': [{ summary: 'Elternabend', location: 'Schule', start: { dateTime: day(0, 19, 30) }, end: { dateTime: day(0, 21) } }, { summary: 'Oma Geburtstag', start: { date: ymd(day(2, 12)) }, end: { date: ymd(day(3, 12)) } }],
    'calendar.arbeit': [{ summary: 'Team-Termin', start: { dateTime: day(0, 9) }, end: { dateTime: day(0, 10) } }, { summary: 'Zahnarzt', location: 'Praxis Mitte', start: { dateTime: day(1, 8, 15) }, end: { dateTime: day(1, 9) } }],
    'calendar.muell': [{ summary: 'Gelbe Tonne', start: { date: ymd(day(1, 12)) }, end: { date: ymd(day(2, 12)) } }],
  };
  // Energie
  add('sensor.pv_leistung', 3200, { unit_of_measurement: 'W' });
  add('sensor.hausverbrauch', 900, { unit_of_measurement: 'W' });
  add('sensor.speicher_ladestand', 78, { unit_of_measurement: '%' });
  add('sensor.netz_leistung', 0, { unit_of_measurement: 'W' });

  const stats = {};
  for (const id of Object.keys(states).filter((i) => i.startsWith('sensor.waze'))) {
    const base = { 'sensor.waze_home_schule': 12, 'sensor.waze_home_buero_home_buero': 19, 'sensor.waze_home_flughafen': 30 }[id] || 8;
    stats[id] = [];
    for (let x = t - 28 * 24 * HOUR; x < t - HOUR; x += HOUR) stats[id].push({ start: x - (x % HOUR), mean: base });
  }
  const calls = [];
  return {
    states,
    entities,
    themes: { darkMode: dark },
    config: { latitude: 51.0, longitude: 10.0, location_name: 'Musterstadt' },
    calls,
    callService: async (domain, service, data, target) => { calls.push({ domain, service, data, target }); },
    callApi: async (method, path) => cal[decodeURIComponent(path).split('?')[0].replace('calendars/', '')] || [],
    callWS: async (msg) => (msg.type === 'recorder/statistics_during_period' ? stats : null),
    connection: { subscribeMessage: async (cb) => { setTimeout(() => cb({ forecast: fc }), 0); return () => {}; } },
  };
}
