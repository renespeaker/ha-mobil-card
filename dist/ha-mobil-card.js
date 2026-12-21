/* ha-mobil-card – erzeugt aus src/, nicht von Hand ändern */
(() => {
// Reine Logik ohne DOM: Entitäten finden und auswerten. Wird mit card.js zu dist/ha-mobil-card.js gebündelt.

const HOUR = 3600000;
const toMs = (t) => (typeof t === 'number' ? (t < 1e11 ? t * 1000 : t) : Date.parse(t));
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const toEntry = (x) => (typeof x === 'string' ? { entity: x } : x && typeof x === 'object' ? { ...x, entity: x.entity || x.entity_id } : null);
const BAD = new Set(['unavailable', 'unknown', '', 'none']);

/** Ein Wert ist nutzbar (nicht unavailable/unknown). */
const usable = (s) => !!s && !BAD.has(String(s.state).toLowerCase());

/** Uhrzeit oder „gestern 18:04“ / „Mo 18:04“ für ältere Zeitpunkte. */
function clock(ms, now) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const n = new Date(now);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86400000);
  if (diff === 0) return hhmm(d);
  if (diff === 1) return `gestern ${hhmm(d)}`;
  if (diff < 7) return `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()]} ${hhmm(d)}`;
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

// ---------------------------------------------------------------- Türen und Bewegung

/**
 * Art eines Melders: 'contact' (Tür/Fenster/Tor, an = offen), 'motion' (an = Bewegung),
 * 'event' (Zustand ist ein Zeitstempel, z. B. event.* oder image.* der Türstation).
 */
function sensorKind(id, state, hint) {
  if (hint) return hint;
  const dom = String(id).split('.')[0];
  if (['event', 'image', 'camera'].includes(dom)) return 'event';
  const a = (state && state.attributes) || {};
  const dc = String(a.device_class || '');
  if (['motion', 'occupancy', 'presence', 'moving'].includes(dc)) return 'motion';
  if (['door', 'window', 'garage_door', 'opening', 'lock'].includes(dc)) return 'contact';
  const txt = `${id} ${a.friendly_name || ''}`.toLowerCase();
  if (/bewegung|motion|praesenz|präsenz|presence/.test(txt)) return 'motion';
  if (dom === 'cover') return 'contact';
  return 'contact';
}

/** Zeitpunkt eines Ereignis-Melders (event- und image-Entitäten haben den Zeitstempel als Zustand). */
function eventTime(state) {
  if (!usable(state)) return null;
  const t = Date.parse(state.state);
  if (Number.isFinite(t)) return t;
  const lc = Date.parse(state.last_changed);
  return Number.isFinite(lc) ? lc : null;
}

/**
 * Zustand eines Melders für die Anzeige: { tone: good|warn|bad|motion|none, text, active, since }.
 * recentMs: wie lange ein Ereignis als „gerade eben“ zählt.
 */
function sensorStatus(id, state, now, { kind, recentMs = 5 * 60000 } = {}) {
  const k = sensorKind(id, state, kind);
  // Ereignis ohne bisherigen Zeitpunkt (z. B. noch nie geklingelt): kein Fehler, nur „–“.
  if (k === 'event' && state && String(state.state).toLowerCase() === 'unknown') return { kind: k, tone: 'none', text: '–', active: false, since: null };
  if (!state || !usable(state)) return { kind: k, tone: 'warn', text: 'nicht erreichbar', active: false, since: null };
  const since = Date.parse(state.last_changed);
  if (k === 'event') {
    const t = eventTime(state);
    const fresh = t !== null && now - t < recentMs;
    return { kind: k, tone: fresh ? 'motion' : 'none', text: t ? clock(t, now) : '–', active: fresh, since: t };
  }
  const on = ['on', 'open', 'opening', 'unlocked', 'detected'].includes(String(state.state).toLowerCase());
  if (k === 'motion') return { kind: k, tone: on ? 'motion' : 'none', text: on ? 'jetzt' : Number.isFinite(since) ? `ruhig seit ${clock(since, now)}` : 'ruhig', active: on, since };
  if (String(id).startsWith('cover.')) {
    const open = String(state.state) !== 'closed';
    return { kind: k, tone: open ? 'warn' : 'good', text: open ? 'offen' : 'zu', active: open, since };
  }
  return { kind: k, tone: on ? 'bad' : 'good', text: on ? 'offen' : 'zu', active: on, since };
}

/** Aussage für den Kopf aus allen Meldern und der Klingel. */
function headStatus(rows, { ringAt = null, now, ringInSub = false }) {
  const open = rows.filter((r) => r.st.kind === 'contact' && r.st.active);
  const moving = rows.filter((r) => r.st.kind !== 'contact' && r.st.active);
  const offline = rows.filter((r) => r.st.text === 'nicht erreichbar');
  const ringFresh = ringAt && now - ringAt < 5 * 60000;
  const ringText = ringAt && ringInSub ? `zuletzt geklingelt ${clock(ringAt, now)}` : '';
  const sub = (first) => [first, ringFresh ? '' : ringText].filter(Boolean).join(' · ');
  if (ringFresh) return { tone: 'ring', title: 'Es hat geklingelt', sub: `${hhmm(new Date(ringAt))}${open.length ? ` · ${open.map((r) => r.name).join(', ')} offen` : ''}` };
  if (open.length) return { tone: 'bad', title: open.length === 1 ? `${open[0].name} offen` : `${open.length}× offen`, sub: sub(open.length > 1 ? open.map((r) => r.name).join(', ') : moving.length ? `Bewegung ${moving.map((r) => r.name).join(', ')}` : '') };
  if (moving.length) return { tone: 'motion', title: `Bewegung ${moving[0].name}`, sub: sub(rows.some((r) => r.st.kind === 'contact') ? 'Türen zu' : '') };
  const contacts = rows.filter((r) => r.st.kind === 'contact');
  const base = contacts.length && contacts.every((r) => r.st.text !== 'nicht erreichbar') ? 'Türen zu' : '';
  const off = offline.length ? (offline.length <= 2 ? `${offline.map((r) => r.name).join(', ')} nicht erreichbar` : `${offline.length} Melder nicht erreichbar`) : '';
  return { tone: offline.length ? 'warn' : 'good', title: 'Alles ruhig', sub: sub([base, off].filter(Boolean).join(' · ')) };
}

/** Melderliste: aus der Konfiguration, sonst aus Türstation und Kameras abgeleitet. */
/** Personen aus config.people (person.*), nur ausdrücklich eingetragene. */
function peopleList(config) {
  return Array.isArray(config.people) ? config.people.map(toEntry).filter((e) => e && e.entity) : [];
}

/** Ort einer Person: „Zuhause“, Zonenname, „Unterwegs“ oder „kein Standort“, dazu „seit …“. */
function personStatus(st, now) {
  if (!st || BAD.has(String(st.state).toLowerCase())) return { text: 'kein Standort', since: '', tone: 'off', home: false };
  const s = String(st.state);
  const home = s === 'home';
  const text = home ? 'Zuhause' : s === 'not_home' ? 'Unterwegs' : s;
  let since = '';
  const t = Date.parse(st.last_changed);
  if (Number.isFinite(t) && t <= now) {
    const d = new Date(t);
    const days = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
    since = days === 0 ? `seit ${hhmm(d)}` : days === 1 ? `seit gestern ${hhmm(d)}` : days < 7 ? `seit ${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()]}` : '';
  }
  return { text, since, tone: home ? 'good' : s === 'not_home' ? '' : 'zone', home };
}

function sensorList(config) {
  if (Array.isArray(config.sensors)) return config.sensors.map(toEntry).filter((e) => e && e.entity);
  const out = [];
  for (const c of config.cameras || []) if (c && c.motion) out.push({ entity: c.motion, name: c.name });
  return out;
}

// ---------------------------------------------------------------- Hinweise (Kopf)

const APPLIANCES = [
  [/wasch/i, 'Wäsche'],
  [/trockn/i, 'Trockner'],
  [/geschirr|spul|spül/i, 'Spülmaschine'],
  [/backofen|ofen/i, 'Backofen'],
];

/**
 * Hinweise für den Kopf: Endzeiten laufender Geräte (Home Connect: …_programm_endzeit / …_finish_time)
 * und eingetragene Hinweise (z. B. Müllabfuhr). Liefert [{ icon, text, tone }].
 */
function hints(hass, config, now, extra) {
  const states = hass.states || {};
  const out = [];
  for (const h of (config.hints || []).map(toEntry).filter(Boolean)) {
    const s = states[h.entity];
    if (!usable(s)) continue;
    const a = s.attributes || {};
    const days = Number(a.daysTo !== undefined ? a.daysTo : a.days_to !== undefined ? a.days_to : NaN);
    if (Number.isFinite(days)) {
      if (days > (h.days !== undefined ? Number(h.days) : 1)) continue;
      const what = h.name || a.friendly_name || s.state;
      out.push({ icon: h.icon || 'trash', text: `${days <= 0 ? 'Heute' : days === 1 ? 'Morgen' : `In ${days} Tagen`}: ${what}`, tone: 'accent' });
      continue;
    }
    if (h.only && String(s.state) !== String(h.only)) continue;
    out.push({ icon: h.icon || 'info', text: h.name ? `${h.name}: ${s.state}` : String(s.state), tone: h.tone || 'accent' });
  }
  const waste = [...(extra || [])];
  for (const w of (config.waste || []).map(toEntry).filter(Boolean)) {
    const s = states[w.entity];
    if (!usable(s)) continue;
    const days = wasteDays(s.state, s.attributes, now);
    if (days !== null) waste.push({ name: w.name || (s.attributes || {}).friendly_name || w.entity, days });
  }
  const wh = wasteHint(waste, now, config.waste_days !== undefined ? Number(config.waste_days) : 7);
  if (wh) out.unshift(wh);
  if (config.appliances !== false) {
    for (const [id, s] of Object.entries(states)) {
      if (!/^sensor\..*(programm_endzeit|finish_time|program_finish_time|endzeit)$/.test(id)) continue;
      const t = Date.parse(s.state);
      if (!Number.isFinite(t) || t < now || t - now > 24 * HOUR) continue;
      const hit = APPLIANCES.find(([re]) => re.test(id));
      out.push({ icon: 'wash', text: `${hit ? hit[1] : 'Gerät'} fertig ${hhmm(new Date(t))}`, tone: 'good' });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Müllabfuhr (wie ha-start2-card)

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

/** Tage bis zur Abholung: Attribut daysTo, Zahl, Datum oder Text wie „morgen“ / „in 5 Tagen“. */
function wasteDays(state, attributes, now) {
  const today = startOfDay(now);
  const diff = (d) => Math.round((startOfDay(d) - today) / 86400000);
  const a = attributes && attributes.daysTo;
  if (a !== undefined && a !== null && a !== '' && Number.isFinite(Number(a))) return Number(a);
  const t = String(state === undefined || state === null ? '' : state).trim();
  if (/^\d{1,3}$/.test(t)) return Number(t);
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return diff(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  m = t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return diff(new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  if (/übermorgen/i.test(t)) return 2;
  if (/heute|today/i.test(t)) return 0;
  if (/morgen|tomorrow/i.test(t)) return 1;
  m = t.match(/in\s+(\d{1,3})\s+(tag|day)/i);
  if (m) return Number(m[1]);
  return null;
}

/** Kalendereinträge (REST calendars/…) → [{ name, days }]. */
function wasteFromCalendar(raw, now) {
  const today = startOfDay(now);
  const out = [];
  for (const e of raw || []) {
    const p = e.start || {};
    const d = p.date ? new Date(...p.date.split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x)))) : p.dateTime ? new Date(p.dateTime) : typeof p === 'string' ? new Date(p) : null;
    if (!d || Number.isNaN(d.getTime())) continue;
    out.push({ name: e.summary || 'Müll', days: Math.round((startOfDay(d) - today) / 86400000) });
  }
  return out;
}

/** Nächste Abholung als Hinweis: „Müll heute/morgen/Mi: Gelbe Tonne, Papier“. */
function wasteHint(items, now, maxDays = 7) {
  const list = (items || []).filter((x) => Number.isFinite(x.days) && x.days >= 0 && x.days <= maxDays);
  if (!list.length) return null;
  const first = Math.min(...list.map((x) => x.days));
  const names = [...new Set(list.filter((x) => x.days === first).map((x) => x.name))];
  const d = new Date(now + first * 86400000);
  const when = first === 0 ? 'heute' : first === 1 ? 'morgen' : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()];
  return { icon: 'trash', text: `Müll ${when}: ${names.join(', ')}`, tone: first === 0 ? 'bad' : first === 1 ? 'accent' : '' };
}

// ---------------------------------------------------------------- Termine

/** Kalender für „Termine“: eingetragen, sonst alle calendar.* außer dem Müllkalender. */
function calendarList(hass, config) {
  const c = config.events || {};
  if (Array.isArray(c.calendars) && c.calendars.length) return c.calendars.map(toEntry).filter((e) => e && e.entity);
  const skip = new Set([config.waste_calendar, ...((c.exclude || []).map(String))].filter(Boolean));
  return Object.keys(hass.states || {}).filter((id) => id.startsWith('calendar.') && !skip.has(id)).sort().map((entity) => ({ entity }));
}

const evTime = (p) => {
  if (!p) return null;
  if (typeof p === 'string') p = p.length <= 10 ? { date: p } : { dateTime: p };
  if (p.dateTime) return { d: new Date(p.dateTime), allDay: false };
  if (p.date) { const [y, m, d] = p.date.split('-').map(Number); return { d: new Date(y, m - 1, d), allDay: true }; }
  return null;
};

/** Einträge aller Kalender zusammenführen; die nächsten count, laufende zuerst. */
function nextEvents(byCal, now, count = 3) {
  const out = [];
  for (const { cal, events } of byCal) {
    for (const e of events || []) {
      const s = evTime(e.start);
      if (!s) continue;
      const en = evTime(e.end);
      const end = en ? en.d : s.d;
      if (end.getTime() <= now && !(s.allDay && end.getTime() === s.d.getTime() && startOfDay(now).getTime() === s.d.getTime())) continue;
      out.push({ title: e.summary || '(ohne Titel)', where: e.location || '', start: s.d, end, allDay: s.allDay, cal: cal.name || '', running: s.d.getTime() <= now });
    }
  }
  const seen = new Set();
  return out.sort((a, b) => a.start - b.start || a.allDay - b.allDay)
    .filter((e) => { const k = `${e.title}|${+e.start}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, count);
}

/** „Heute“, „Morgen“, „Mo 21.12.“ */
function dayLabel(d, now) {
  const diff = Math.round((startOfDay(d) - startOfDay(now)) / 86400000);
  if (diff <= 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  return `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
}

// ---------------------------------------------------------------- Schnell-Knöpfe

/** Knöpfe aus der Konfiguration oder sinnvolle Vorgaben (Rollläden, Lichter), je nachdem was es gibt. */
function actionList(hass, config) {
  if (Array.isArray(config.actions)) return config.actions.filter((a) => a && (a.entity || a.service || a.action));
  const ids = Object.keys((hass && hass.states) || {});
  const out = [];
  if (ids.some((i) => i.startsWith('cover.'))) {
    out.push({ name: 'Rollläden zu', icon: 'blind', service: 'cover.close_cover', target: { entity_id: 'all' }, confirm: true });
    out.push({ name: 'Rollläden auf', icon: 'blindup', service: 'cover.open_cover', target: { entity_id: 'all' }, confirm: true });
  }
  if (ids.some((i) => i.startsWith('light.'))) out.push({ name: 'Alle Lichter aus', icon: 'off', service: 'light.turn_off', target: { entity_id: 'all' }, confirm: true });
  return out;
}

/** Ist ein Knopf gerade „an“ (für Schalter/Lichter/Helfer)? */
function actionOn(hass, a) {
  if (!a.entity) return false;
  const s = hass.states[a.entity];
  return !!s && ['on', 'open', 'home', 'playing', 'unlocked'].includes(String(s.state));
}

/** Dienst-Aufruf eines Knopfes: { domain, service, data, target }. Ohne Dienst wird die Entität umgeschaltet. */
function actionCall(a) {
  const svc = a.service || a.action;
  if (svc) {
    const [domain, service] = String(svc).split('.');
    return { domain, service, data: a.data || {}, target: a.target || (a.entity ? { entity_id: a.entity } : undefined) };
  }
  const dom = String(a.entity).split('.')[0];
  if (dom === 'button' || dom === 'input_button') return { domain: dom, service: 'press', data: {}, target: { entity_id: a.entity } };
  if (dom === 'script') return { domain: 'script', service: 'turn_on', data: {}, target: { entity_id: a.entity } };
  if (dom === 'scene') return { domain: 'scene', service: 'turn_on', data: {}, target: { entity_id: a.entity } };
  if (dom === 'lock') return { domain: 'lock', service: 'unlock', data: {}, target: { entity_id: a.entity } };
  return { domain: 'homeassistant', service: 'toggle', data: {}, target: { entity_id: a.entity } };
}

// ---------------------------------------------------------------- Fahrzeit (Waze)

const PLATES = { B: 'Berlin', BN: 'Bonn', D: 'Düsseldorf', DO: 'Dortmund', E: 'Essen', F: 'Frankfurt', H: 'Hannover', HB: 'Bremen', HH: 'Hamburg', K: 'Köln', KO: 'Koblenz', M: 'München', S: 'Stuttgart' };

/** „Waze Home H Hbf Home H Hbf“ → „Hannover Hbf“ (wie ha-waze-card). */
function shortName(name, entityId = '') {
  let s = String(name || '').trim();
  if (!s) s = String(entityId).replace(/^sensor\./, '').replace(/_/g, ' ');
  s = s.replace(/^umgebung\s+/i, '').replace(/^waze\s+/i, '').replace(/\s+(travel time|fahrzeit|reisezeit)$/i, '').replace(/,\s*$/, '').trim();
  const w = s.split(/\s+/);
  if (w.length % 2 === 0) {
    const a = w.slice(0, w.length / 2).join(' ');
    if (a.toLowerCase() === w.slice(w.length / 2).join(' ').toLowerCase()) s = a;
  }
  s = s.replace(/^home\s+/i, '').replace(/,\s*$/, '').trim() || s;
  s = s.replace(/^([a-zäöü]{1,3}) hbf$/i, (m, p) => (PLATES[p.toUpperCase()] ? `${PLATES[p.toUpperCase()]} Hbf` : m));
  s = s.replace(/^bh (.+)$/i, (m, x) => `Bahnhof ${x}`);
  return s;
}

const isNode = (n) => /^(kreuz|dreieck|ak|ad|anschlussstelle|as)\b/i.test(n);

/** Die Strecken für „Fahrzeit“: eingetragen, sonst alle Waze-Ziele (ohne Autobahnkreuze), nächstes zuerst. */
function findTrips(hass, config = {}) {
  const t = config.trips || {};
  const states = hass.states || {};
  const names = t.names || {};
  let list;
  if (Array.isArray(t.entities) && t.entities.length) {
    list = t.entities.map(toEntry).filter((e) => e && e.entity);
  } else {
    let ids = Object.values(hass.entities || {}).filter((e) => e.platform === 'waze_travel_time' && String(e.entity_id).startsWith('sensor.')).map((e) => e.entity_id);
    if (!ids.length) ids = Object.keys(states).filter((id) => id.startsWith('sensor.') && /waze/i.test(id));
    list = ids.map((entity) => ({ entity }));
  }
  const rows = list.map((e) => {
    const s = states[e.entity];
    const raw = e.name || names[e.entity] || shortName(s && s.attributes && s.attributes.friendly_name, e.entity);
    const title = String(raw).replace(/\s*\([^)]*\)\s*$/, '');
    const dist = Number(s && s.attributes && s.attributes.distance);
    return { id: e.entity, name: title, node: isNode(title), dist: Number.isFinite(dist) ? dist : Infinity, route: (s && s.attributes && s.attributes.route) || '' };
  });
  const manual = Array.isArray(t.entities) && t.entities.length;
  if (!manual && Array.isArray(t.include) && t.include.length) {
    // Ziele nach Namen wählen, in der eingetragenen Reihenfolge (Groß/klein egal, erst genau, dann Teiltext).
    const norm = (x) => String(x).toLowerCase().trim();
    const used = new Set();
    const out = [];
    for (const want of t.include) {
      const w = norm(want);
      const hit = rows.find((r) => !used.has(r.id) && norm(r.name) === w) || rows.find((r) => !used.has(r.id) && norm(r.name).includes(w));
      if (hit) { used.add(hit.id); out.push(hit); }
    }
    return out.slice(0, Number(t.count) || out.length);
  }
  const pick = manual ? rows : rows.filter((r) => !r.node).sort((a, b) => a.dist - b.dist || a.name.localeCompare(b.name, 'de'));
  return pick.slice(0, Number(t.count) || (manual ? rows.length : 3));
}

const weekday = (d) => (d.getDay() + 6) % 7;

/** Stundenmittel (recorder) zu Wochenprofil [7][24] mitteln. */
function buildProfile(stats) {
  const sum = Array.from({ length: 7 }, () => Array(24).fill(0));
  const n = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of stats || []) {
    const t = toMs(r.start);
    if (!Number.isFinite(r.mean) || !Number.isFinite(t)) continue;
    const d = new Date(t);
    sum[weekday(d)][d.getHours()] += r.mean;
    n[weekday(d)][d.getHours()] += 1;
  }
  const cell = sum.map((row, w) => row.map((s, h) => (n[w][h] ? s / n[w][h] : null)));
  const hour = Array.from({ length: 24 }, (_, h) => {
    let s = 0;
    let c = 0;
    for (let w = 0; w < 7; w++) { s += sum[w][h]; c += n[w][h]; }
    return c ? s / c : null;
  });
  return { cell, hour };
}

function typicalAt(profile, date) {
  if (!profile) return null;
  const v = profile.cell[weekday(date)][date.getHours()];
  return v !== null ? v : profile.hour[date.getHours()];
}

/** Vergleich mit üblich: good | warn | bad | none (wie ha-waze-card). */
function level(cur, typ) {
  if (cur === null || typ === null || typ === undefined || typ <= 0) return 'none';
  const r = cur / typ;
  const d = cur - typ;
  if (r >= 1.35 && d >= 5) return 'bad';
  if (r >= 1.15 && d >= 2) return 'warn';
  return 'good';
}

function deltaText(cur, typ) {
  if (cur === null || typ === null || typ === undefined) return '';
  const d = Math.round(cur - typ);
  if (d >= 1) return `+${d} min`;
  if (d <= -1) return `−${-d} min`;
  return 'wie üblich';
}

function minutes(state) {
  if (!usable(state)) return null;
  const v = parseFloat(state.state);
  return Number.isFinite(v) ? v : null;
}

// ---------------------------------------------------------------- Tanken (Tankerkönig)

const FUELS = { e10: 'Super E10', e5: 'Super E5', diesel: 'Diesel' };

function fuelOf(entityId, attrs = {}) {
  const f = String(attrs.fuel_type || '').toLowerCase();
  if (FUELS[f]) return f;
  const id = String(entityId);
  if (/_e10(_\d+)?$/.test(id)) return 'e10';
  if (/_diesel(_\d+)?$/.test(id)) return 'diesel';
  if (/_(super|e5|super_e5)(_\d+)?$/.test(id)) return 'e5';
  return null;
}

const BRANDS = { ESSO: 'Esso', ARAL: 'Aral', SHELL: 'Shell', CLASSIC: 'Classic', BFT: 'bft', STAR: 'star', AGIP: 'Agip', TOTAL: 'Total', TOTALENERGIES: 'TotalEnergies', AVIA: 'Avia', JET: 'JET', Q1: 'Q1', REWE: 'REWE', HEM: 'HEM' };
const brandName = (b) => (String(b || '').trim() ? BRANDS[String(b).trim().toUpperCase()] || String(b).trim() : '');
function niceStreet(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  if (!t || t !== t.toUpperCase() || !/[A-ZÄÖÜ]{3}/.test(t)) return t;
  return t.toLowerCase().replace(/(^|[\s\-(/])([a-zäöüß])/g, (m, a, c) => a + c.toUpperCase());
}

function price(state) {
  if (!usable(state)) return null;
  const v = parseFloat(state.state);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** 1.689 → { main: '1,68', sup: '9' } */
function splitPrice(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return { main: '–', sup: '' };
  const s = (Math.round(v * 1000) / 1000).toFixed(3);
  return { main: s.slice(0, -1).replace('.', ','), sup: s.slice(-1) };
}
const euro = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : `${v.toFixed(2).replace('.', ',')} €`);

/** Tankstellen der Integration Tankerkönig für eine Sorte: [{ id, name, street, price, open }]. */
function stations(hass, fuel = 'e10') {
  const states = hass.states || {};
  const reg = Object.values(hass.entities || {});
  let ids = reg.filter((e) => e.platform === 'tankerkoenig' && String(e.entity_id).startsWith('sensor.')).map((e) => e.entity_id);
  if (!ids.length) ids = Object.keys(states).filter((id) => id.startsWith('sensor.') && /tankerkoenig|tankerkönig/i.test(String((states[id].attributes || {}).attribution || '')));
  const out = [];
  for (const id of ids) {
    const s = states[id];
    const a = (s && s.attributes) || {};
    if (fuelOf(id, a) !== fuel) continue;
    const r = hass.entities && hass.entities[id];
    let open = null;
    if (r && r.device_id) {
      const b = reg.find((x) => x.platform === 'tankerkoenig' && x.device_id === r.device_id && String(x.entity_id).startsWith('binary_sensor.'));
      if (b && states[b.entity_id]) open = states[b.entity_id].state === 'on';
    }
    out.push({ id, name: brandName(a.brand) || shortName(a.friendly_name, id), street: [niceStreet(a.street), a.house_number].filter(Boolean).join(' '), price: price(s), open });
  }
  return out;
}

/** Lieblingstankstelle (Text in Name/Straße oder Entitäts-ID) und günstigste geöffnete. */
function fuelPick(list, favorite) {
  const valid = list.filter((s) => s.price !== null);
  const fav = favorite ? valid.find((s) => s.id === favorite || `${s.name} ${s.street}`.toLowerCase().includes(String(favorite).toLowerCase())) || null : null;
  const pool = valid.filter((s) => s.open !== false && (!fav || s.id !== fav.id));
  const cheap = pool.length ? pool.reduce((a, b) => (b.price < a.price ? b : a)) : null;
  return { fav, cheap };
}

/**
 * Die count günstigsten geöffneten Tankstellen, nach Preis; die Lieblingstankstelle ist immer dabei
 * (steht sie nicht unter den günstigsten, kommt sie ans Ende). [{ ...station, fav, rank }]
 */
function fuelList(list, favorite, count = 3) {
  const valid = list.filter((s) => s.price !== null);
  const { fav } = fuelPick(list, favorite);
  const open = valid.filter((s) => s.open !== false).sort((a, b) => a.price - b.price);
  const top = open.slice(0, Math.max(1, count));
  const out = top.map((s, i) => ({ ...s, fav: !!fav && s.id === fav.id, rank: i + 1 }));
  if (fav && !out.some((s) => s.fav)) out.push({ ...fav, fav: true, rank: open.indexOf(fav) + 1 || null });
  return out;
}

// ---------------------------------------------------------------- Wetter

const RAINY = /rain|pour|snow|hail|lightning|regen|schnee/i;

/** Aussage aus der Stundenvorhersage: „Ab 13:00 Regen“, „Regen bis 15:00“, „Trocken bis 22:00“. */
function rainText(hours, now) {
  const list = (hours || []).filter((h) => Date.parse(h.datetime) >= now - HOUR).slice(0, 12);
  if (!list.length) return '';
  const wet = (h) => (Number(h.precipitation) || 0) >= 0.1 || (Number(h.precipitation_probability) || 0) >= 60 || RAINY.test(h.condition || '');
  const t = (h) => hhmm(new Date(Date.parse(h.datetime)));
  if (wet(list[0])) {
    const dry = list.find((h) => !wet(h));
    return dry ? `Regen bis etwa ${t(dry)}` : 'Regen in den nächsten Stunden';
  }
  const first = list.find(wet);
  return first ? `Ab ${t(first)} Regen` : `Trocken bis ${t(list[list.length - 1])}`;
}

const CONDITIONS = {
  'clear-night': 'Klar', cloudy: 'Bewölkt', exceptional: 'Unwetter', fog: 'Nebel', hail: 'Hagel', lightning: 'Gewitter',
  'lightning-rainy': 'Gewitter', partlycloudy: 'Teils bewölkt', pouring: 'Starkregen', rainy: 'Regen', snowy: 'Schnee',
  'snowy-rainy': 'Schneeregen', sunny: 'Sonnig', windy: 'Windig', 'windy-variant': 'Windig',
};

// ---------------------------------------------------------------- Energie

/** Zahl und Einheit einer Leistung in kW. W wird umgerechnet. */
function kw(state) {
  if (!usable(state)) return null;
  const v = parseFloat(state.state);
  if (!Number.isFinite(v)) return null;
  const u = String((state.attributes || {}).unit_of_measurement || 'W');
  return /^kW$/i.test(u) ? v : /^MW$/i.test(u) ? v * 1000 : v / 1000;
}
const kwText = (v) => (v === null ? '–' : `${(Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v)).toString().replace('.', ',')} kW`);


const VERSION = '0.1.8';
const TAG = 'ha-mobil-card';

const I = {
  house: 'M12 3 2 12h3v8h5v-6h4v6h5v-8h3z',
  door: 'M8 3h8a2 2 0 0 1 2 2v16H6V5a2 2 0 0 1 2-2zm7 9a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM4 21h16v1H4z',
  key: 'M7 14a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm5.6-4A6 6 0 1 0 12.6 14H17v4h4v-4h1v-4z',
  bulb: 'M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2zM9 21a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-1H9z',
  moon: 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z',
  bell: 'M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11a6 6 0 0 0-5-5.9V4a1 1 0 0 0-2 0v1.1A6 6 0 0 0 6 11v5l-2 2v1h16v-1z',
  walk: 'M13.5 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3A7.3 7.3 0 0 0 19 13v-2a5 5 0 0 1-4.3-2.4l-1-1.6a2 2 0 0 0-2.5-.8L6 8.3V13h2V9.6z',
  garage: 'M12 3 2 8v13h3v-9h14v9h3V8zM7 14h10v2H7zm0 3h10v2H7z',
  window: 'M3 4h18v16H3zm2 2v12h6V6zm8 0v12h6V6z',
  blind: 'M3 3h18v2H3zm1 3h16v3H4zm0 4h16v3H4zm0 4h16v3H4zm7 4h2v3h-2z',
  blindup: 'M3 3h18v2H3zm1 3h16v3H4zm8 5 5 5h-3v5h-4v-5H7z',
  off: 'M13 3h-2v10h2zm4.8 2.2-1.4 1.4A7 7 0 1 1 7.6 6.6L6.2 5.2A9 9 0 1 0 17.8 5.2z',
  away: 'M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5zm-1 15-4-4 1.4-1.4L11 13.2l5.6-5.6L18 9z',
  trash: 'M9 3v1H4v2h16V4h-5V3zM5 7l1 14h12l1-14z',
  wash: 'M5 2h14a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm7 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM7 4a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  info: 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20z',
  star: 'm12 2 3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21l1.4-7L2 9.3l7-.8z',
  play: 'M8 5v14l11-7z',
  sound: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z',
  mute: 'M3 9v6h4l5 5V4L7 9H3zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z',
  full: 'M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z',
  close: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z',
  power: 'M13 3h-2v10h2zm4.8 2.2-1.4 1.4A7 7 0 1 1 7.6 6.6L6.2 5.2A9 9 0 1 0 17.8 5.2z',
  warn: 'M1 21h22L12 2zm12-3h-2v-2h2zm0-4h-2v-4h2z',
};
const svg = (p, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><path d="${p}"/></svg>`;
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Eigenes Symbol (Name aus I) oder mdi:… über ha-icon. */
const icon = (name, fallback) => {
  if (name && I[name]) return svg(I[name]);
  if (name && /^mdi:|^hass:/.test(name) && customElements.get('ha-icon')) return `<ha-icon icon="${esc(name)}"></ha-icon>`;
  return svg(I[fallback] || I.power);
};
const sensorIcon = (r) => (r.st.kind === 'motion' || r.st.kind === 'event' ? I.walk : /garag|tor/i.test(r.name) ? I.garage : /fenster|terrass|schiebe/i.test(r.name) ? I.window : I.door);

const STYLE = `
:host{display:block;--bg:#F2F4F6;--card:#FFFFFF;--inner:#EEF1F4;--line:#D9DFE5;--text:#16202A;--muted:#55626E;--border:#B5C0CA;--accent:#F2B544;--accent-ink:#8A5D00;--good:#1E9E7A;--warn:#C98A00;--bad:#D64545;--rain:#3D8FE6;--motion:#E07B39;--ring:#7C4DDB}
:host([data-theme="dark"]){--bg:#0F1418;--card:#182028;--inner:#1F2933;--line:#26313B;--text:#E8EEF2;--muted:#9AA8B4;--border:#33414D;--accent-ink:#F2B544;--good:#5FD4B1;--warn:#F2B544;--bad:#FF6B6B;--rain:#6CB6FF;--motion:#FF9F5A;--ring:#B49CFF}
*{box-sizing:border-box;margin:0}
.wrap{background:var(--bg);color:var(--text);font-family:Inter,Roboto,system-ui,-apple-system,sans-serif;padding:10px 12px 24px;display:flex;flex-direction:column;gap:10px;max-width:520px;margin:0 auto;-webkit-tap-highlight-color:transparent}
svg{width:20px;height:20px;fill:currentColor;flex:none}
ha-icon{--mdc-icon-size:22px;display:inline-flex}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;touch-action:manipulation}
.c{background:var(--card);border-radius:14px;padding:12px}
h3{font-size:11.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:8px;min-height:18px;margin-bottom:9px}
h3 .r{margin-left:auto;text-transform:none;letter-spacing:0;font-weight:500;font-size:12.5px;text-align:right}
.num{font-variant-numeric:tabular-nums}
.pill{font-size:12px;font-weight:600;padding:4px 9px;border-radius:20px;background:var(--inner);color:var(--muted);display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.pill svg,.pill ha-icon{width:14px;height:14px;--mdc-icon-size:14px}
.pill.accent{background:color-mix(in srgb,var(--accent) 25%,transparent);color:var(--accent-ink)}
.pill.good{background:color-mix(in srgb,var(--good) 15%,transparent);color:var(--good)}
.pill.warn{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}
.pill.bad{background:color-mix(in srgb,var(--bad) 14%,transparent);color:var(--bad)}
.pill.motion{background:color-mix(in srgb,var(--motion) 18%,transparent);color:var(--motion)}
/* Kopf */
.head{display:flex;align-items:center;gap:12px}
.badge{width:48px;height:48px;border-radius:12px;display:grid;place-items:center;flex:none;background:color-mix(in srgb,var(--good) 16%,transparent);color:var(--good)}
.badge svg{width:26px;height:26px}
.badge.bad{background:color-mix(in srgb,var(--bad) 15%,transparent);color:var(--bad)}
.badge.warn{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}
.badge.motion{background:color-mix(in srgb,var(--motion) 18%,transparent);color:var(--motion)}
.badge.ring{background:color-mix(in srgb,var(--ring) 18%,transparent);color:var(--ring)}
.htxt{min-width:0;flex:1}
.ttl{font-size:19px;font-weight:800;letter-spacing:-.3px;line-height:1.15}
.sub{font-size:13px;color:var(--muted);margin-top:2px}
.time{background:var(--inner);border-radius:10px;padding:6px 10px;text-align:right;flex:none}
.time small{display:block;font-size:10px;font-weight:700;letter-spacing:.8px;color:var(--muted);text-transform:uppercase}
.time b{font-size:20px;font-weight:800}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.chips:empty{display:none}
/* Kameras */
.cam{position:relative;border-radius:10px;overflow:hidden;background:#0b1015;aspect-ratio:16/9;display:block;width:100%}
.cam > .live{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.cam .none{position:absolute;inset:0;display:grid;place-items:center;color:#9AA8B4;font-size:13px;padding:12px;text-align:center}
.tag{position:absolute;top:8px;left:8px;font-size:10.5px;font-weight:700;letter-spacing:.8px;color:#fff;background:rgba(0,0,0,.45);padding:3px 7px;border-radius:6px;display:flex;gap:6px;align-items:center;z-index:1;pointer-events:none}
.tag i{width:7px;height:7px;border-radius:50%;background:#FF4D4D;box-shadow:0 0 0 3px rgba(255,77,77,.3)}
.ts{position:absolute;bottom:8px;right:8px;font-size:11px;color:#fff;background:rgba(0,0,0,.45);padding:3px 7px;border-radius:6px;z-index:1;pointer-events:none}
.ts.motion{background:var(--motion)}
.fs{position:absolute;top:8px;right:8px;width:30px;height:30px;border-radius:8px;background:rgba(0,0,0,.45);display:grid;place-items:center;color:#fff;z-index:1;pointer-events:none}
.fs svg{width:16px;height:16px}
.fs.sm{width:26px;height:26px;top:6px;right:6px}.fs.sm svg{width:14px;height:14px}
.cam .play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:none;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#fff;background:rgba(0,0,0,.55);padding:7px 12px;border-radius:20px;z-index:1;pointer-events:none;white-space:nowrap}
.cam .play svg{width:14px;height:14px}
.cam.paused .play{display:flex}
.btns{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
.btns.n2{grid-template-columns:1fr 1fr}.btns.n1{grid-template-columns:1fr}
.btn{height:46px;border:1.5px solid var(--border);border-radius:10px;display:flex;align-items:center;justify-content:center;gap:7px;font-size:14px;font-weight:600;color:var(--text);background:var(--card)}
.btn.primary{background:var(--text);color:var(--card);border-color:var(--text)}
.btn.on{background:color-mix(in srgb,var(--accent) 22%,var(--card));border-color:var(--accent)}
.duo{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
.duo.n1{grid-template-columns:1fr}
.duo .cam{aspect-ratio:16/10}
/* Melder */
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.st{background:var(--inner);border-radius:10px;padding:9px 10px;display:flex;align-items:center;gap:9px;min-height:52px;min-width:0}
.st .ico{width:30px;height:30px;border-radius:8px;background:var(--card);display:grid;place-items:center;color:var(--muted);flex:none}
.st .ico svg{width:18px;height:18px}
.st div:last-child{min-width:0}
.st b{font-size:13.5px;font-weight:600;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.st span{font-size:12px;color:var(--muted);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.st.good span{color:var(--good);font-weight:600}
.st.bad{box-shadow:inset 0 0 0 1.5px var(--bad)}.st.bad span{color:var(--bad);font-weight:600}.st.bad .ico{color:var(--bad)}
.st.warn span{color:var(--warn);font-weight:600}
.ppl{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.pp{background:var(--inner);border-radius:10px;padding:9px 10px;display:flex;align-items:center;gap:9px;min-width:0}
.pp .av{width:34px;height:34px;border-radius:50%;flex:none;display:grid;place-items:center;font-weight:700;font-size:14px;color:var(--muted);background:var(--card) center/cover no-repeat;box-shadow:0 0 0 2px var(--line)}
.pp.good .av{box-shadow:0 0 0 2px var(--good)}
.pp div:last-child{min-width:0}
.pp b{font-size:13.5px;font-weight:600;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pp span{font-size:12px;color:var(--muted);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pp.good span.w{color:var(--good);font-weight:600}.pp.zone span.w{color:var(--text);font-weight:600}
.pp.off{opacity:.6}
.st.motion .ico{color:var(--motion);background:color-mix(in srgb,var(--motion) 16%,var(--card))}
.st.motion span{color:var(--motion);font-weight:600}
/* Knöpfe */
.acts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.act{background:var(--inner);border-radius:12px;min-height:76px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-size:12.5px;font-weight:600;text-align:center;line-height:1.15;padding:6px 4px;color:var(--text)}
.act svg,.act ha-icon{width:24px;height:24px;--mdc-icon-size:24px;color:var(--muted)}
.act.on{background:color-mix(in srgb,var(--accent) 22%,var(--card));box-shadow:inset 0 0 0 1.5px var(--accent)}
.act.on svg,.act.on ha-icon{color:var(--accent-ink)}
.act.ask{box-shadow:inset 0 0 0 1.5px var(--text)}
.act.done{box-shadow:inset 0 0 0 1.5px var(--good)}
/* Termine */
.ev{display:flex;align-items:center;gap:12px;padding:9px 0;border-top:1px solid var(--line)}
.ev:first-child{border-top:0;padding-top:2px}
.ev .when{width:74px;flex:none}
.ev .when b{font-size:13.5px;font-weight:700;display:block}
.ev .when small{font-size:12px;color:var(--muted)}
.ev .n{flex:1;min-width:0}
.ev .n b{font-size:14.5px;font-weight:600;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ev .n small{display:block;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* Fahrzeit */
.trip{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line)}
.trip:first-child{border-top:0;padding-top:2px}
.trip .n{flex:1;min-width:0}
.trip .n b{font-size:14.5px;font-weight:600;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.trip .n small{display:block;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.trip .v{font-size:22px;font-weight:800;white-space:nowrap}
.trip .v small{font-size:12px;font-weight:500;color:var(--muted);margin-left:2px}
.trip .d{width:90px;text-align:right}
/* Tanken */
.fuel{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fuel.n1{grid-template-columns:1fr}
.f{background:var(--inner);border-radius:10px;padding:9px 10px;min-width:0}
.f small{font-size:12px;color:var(--muted);display:flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.f small svg{width:13px;height:13px;color:var(--accent)}
.f b{font-size:22px;font-weight:800;display:block;margin-top:2px}
.f b sup{font-size:12px}
.f span{font-size:12px;color:var(--muted);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.flist{display:flex;flex-direction:column}
.fr{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--line)}
.fr:first-child{border-top:0;padding-top:0}
.fr .n{flex:1;min-width:0}
.fr .n b{font-size:14.5px;font-weight:600;display:flex;align-items:center;gap:4px}
.fr .n b svg{width:14px;height:14px;color:var(--accent)}
.fr .n small{display:block;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fr .p{text-align:right}
.fr .p b{font-size:20px;font-weight:800;display:block;line-height:1.1}
.fr .p b sup{font-size:11px}
.fr .p small{font-size:11.5px;color:var(--muted)}
.fr .d{width:84px;text-align:right}
.hint:empty{display:none}
.hint{font-size:12.5px;color:var(--muted);margin-top:8px}
.hint b{color:var(--good)}
/* Wetter */
.wx{display:flex;align-items:center;gap:12px}
.wx .t{font-size:36px;font-weight:800;letter-spacing:-1px}
.wx p{font-size:13.5px;font-weight:600}
.wx p small{display:block;font-weight:400;color:var(--muted);font-size:12px;margin-top:2px}
.rain{display:flex;align-items:flex-end;gap:3px;height:38px;margin-top:10px;background:var(--inner);border-radius:8px;padding:4px 6px}
.rain i{flex:1;background:var(--rain);border-radius:2px 2px 0 0;min-height:1px;opacity:.85}
.rx{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);margin-top:3px}
/* Energie */
.en{display:grid;grid-template-columns:repeat(auto-fit,minmax(70px,1fr));gap:6px;text-align:center}
.en > div{background:var(--inner);border-radius:10px;padding:8px 2px}
.en small{display:block;font-size:11px;color:var(--muted)}
.en b{font-size:16px;font-weight:800;white-space:nowrap}
.en b.good{color:var(--good)}
.soc{height:6px;border-radius:3px;background:var(--line);margin:5px 8px 0;position:relative;overflow:hidden}
.soc i{position:absolute;left:0;top:0;bottom:0;border-radius:3px;background:var(--good)}
/* Klingel-Vollbild */
.over{position:fixed;inset:0;z-index:9999;background:#05080a;color:#fff;display:flex;flex-direction:column;font-family:Inter,Roboto,system-ui,-apple-system,sans-serif}
.over[hidden]{display:none}
.over .ocam{position:relative;flex:1;min-height:0;background:#000}
.over .ocam > .live{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.over .ocam.fill > .live{object-fit:cover}
.over .zh{position:absolute;left:50%;bottom:34px;transform:translateX(-50%);font-size:12px;font-weight:600;color:#fff;background:rgba(0,0,0,.5);padding:5px 11px;border-radius:14px;z-index:1;pointer-events:none;white-space:nowrap}
.over.camv .door-only{display:none}
.over.camv .bell{background:rgba(255,255,255,.18);color:#fff}
.over .ocam .play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:none;align-items:center;gap:6px;font-size:14px;font-weight:600;color:#fff;background:rgba(0,0,0,.55);padding:9px 14px;border-radius:22px;z-index:1;pointer-events:none}
.over .ocam .play svg{width:16px;height:16px}
.over .ocam.paused .play{display:flex}
.over .ocam .none{position:absolute;inset:0;display:grid;place-items:center;color:#9AA8B4}
.over .top{position:absolute;top:calc(env(safe-area-inset-top,0px) + 14px);left:16px;right:16px;display:flex;align-items:center;gap:10px;z-index:2}
.over .bell{width:42px;height:42px;border-radius:12px;background:#B49CFF;color:#1d1240;display:grid;place-items:center;flex:none}
.over .bell svg{width:24px;height:24px}
.over h2{font-size:20px;font-weight:800;text-shadow:0 1px 6px rgba(0,0,0,.6)}
.over .top p{font-size:13px;opacity:.8;text-shadow:0 1px 6px rgba(0,0,0,.6)}
.over .snd{margin-left:auto}.over .snd + .x{margin-left:0}
.over .snd.on{background:#F2B544;color:#1d1240}
.over .x{margin-left:auto;width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,.18);display:grid;place-items:center;color:#fff}
.over .shade{position:absolute;left:0;right:0;top:0;height:140px;background:linear-gradient(rgba(0,0,0,.6),transparent);z-index:1;pointer-events:none}
.over .panel{background:#121a20;border-radius:22px 22px 0 0;padding:16px 16px calc(env(safe-area-inset-bottom,0px) + 18px);margin-top:-22px;position:relative;z-index:2}
.slide{height:58px;border-radius:29px;background:rgba(255,255,255,.1);position:relative;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:600;color:rgba(255,255,255,.75);touch-action:none;user-select:none;-webkit-user-select:none}
.slide.ok{background:rgba(95,212,177,.25);color:#5FD4B1}
.slide .k{position:absolute;left:5px;top:5px;width:48px;height:48px;border-radius:50%;background:#5FD4B1;display:grid;place-items:center;color:#0b2a21;transition:transform .25s}
.slide .k.drag{transition:none}
.slide .k svg{width:24px;height:24px}
.rb{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}
.rb button{height:64px;border-radius:12px;background:rgba(255,255,255,.08);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:12.5px;font-weight:600;color:#fff}
.rb button.on{background:rgba(242,181,68,.25);box-shadow:inset 0 0 0 1.5px #F2B544}
.rnote{font-size:12px;color:rgba(255,255,255,.55);margin-top:12px;line-height:1.4}
.foot{font-size:11px;color:var(--muted);text-align:center;margin-top:2px}
`;

// Wie die webrtc-camera-Karte in unsere Felder passt: randlos, füllend.
const WEBRTC_STYLE = 'ha-card{border-radius:0;box-shadow:none;background:transparent;height:100%;overflow:hidden} .player,video-rtc{height:100%} video{width:100%;height:100%;object-fit:cover} .header{display:none}';
const PICTURE_REFRESH_MS = 10000;

class HaMobilCard extends HTMLElement {
  static getStubConfig() {
    return { theme: 'auto' };
  }

  static getConfigElement() {
    return undefined;
  }

  setConfig(config) {
    const c = { theme: 'auto', ...(config || {}) };
    for (const k of ['cameras', 'sensors', 'actions', 'hints']) {
      if (c[k] !== undefined && !Array.isArray(c[k])) throw new Error(`${TAG}: "${k}" muss eine Liste sein`);
    }
    for (const cam of [c.door, ...(c.cameras || [])]) {
      if (cam && /:\/\/[^/@\s]+:[^/@\s]+@/.test(String(cam.stream || ''))) console.warn(`${TAG}: In "stream" steht eine Adresse mit Zugangsdaten. Besser einen go2rtc-Namen eintragen.`);
    }
    this._config = c;
    this._built = false;
    if (this._hass && this.isConnected) this._build();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (!this._config) return;
    if (!this._built && this.isConnected) this._build();
    (this._lives || []).forEach((el) => { if (el.tagName === 'WEBRTC-CAMERA') el.hass = hass; });
    if (first) this._kick();
    this._queue();
  }

  getCardSize() {
    return 20;
  }

  connectedCallback() {
    if (this._hass && this._config && !this._built) this._build();
    this._ptick = setInterval(() => this._checkPaused(), 1000);
    this._tick = setInterval(() => { this._refreshPictures(); this._queue(); if (Date.now() - (this._loaded || 0) > 30 * 60000) this._kick(); else if (Date.now() - (this._evLoaded || 0) > 10 * 60000) { this._evLoaded = Date.now(); this._loadEvents(); } }, 30000);
    this._onHash = () => { if (/klingel/i.test(location.hash)) this._openOver('ring'); };
    window.addEventListener('hashchange', this._onHash);
    if (/klingel/i.test(location.hash)) setTimeout(() => this._openOver('ring'), 300);
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    clearInterval(this._ptick);
    clearTimeout(this._overT);
    window.removeEventListener('hashchange', this._onHash);
    if (this._unsubFc) { this._unsubFc.then((u) => u && u()).catch(() => {}); this._unsubFc = null; }
    this._built = false;
  }

  _now() {
    return Date.now();
  }

  _queue() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; if (this._built) this._update(); });
  }

  // ------------------------------------------------------------ Aufbau

  _build() {
    const c = this._config;
    const h = this._hass;
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this._built = true;
    this._lives = [];
    this._pictures = [];
    const door = c.door || null;
    const cams = (c.cameras || []).slice(0, 2);
    const labels = c.labels === true;
    this._actions = actionList(h, c);
    this._sensors = sensorList(c);
    this._people = peopleList(c);
    const doorBtns = [];
    if (door && door.open) doorBtns.push(`<button class="btn primary" data-do="open">${svg(I.key)}Öffnen</button>`);
    if (door && door.light) doorBtns.push(`<button class="btn" data-do="light" id="dlight">${svg(I.bulb)}Licht</button>`);
    if (door && door.night) doorBtns.push(`<button class="btn" data-do="night">${svg(I.moon)}Nacht</button>`);

    const sec = {
      door: door ? `<div class="c"><h3>${esc(door.name || 'Haustür')}<span class="r" id="dring"></span></h3>
        <div class="cam" data-cam="door" role="button" aria-label="Vollbild">${labels ? '<span class="tag"><i></i>LIVE</span>' : ''}<span class="play">${svg(I.play)}Antippen</span><span class="fs">${svg(I.full)}</span></div>
        ${doorBtns.length ? `<div class="btns n${doorBtns.length}">${doorBtns.join('')}</div>` : ''}
        ${cams.length ? `<div class="duo n${cams.length}">${cams.map((cam, i) => `<div class="cam" data-cam="${i}">${labels ? `<span class="tag">${esc(String(cam.name || '').toUpperCase())}</span>` : ''}<span class="play">${svg(I.play)}Antippen</span><span class="ts" id="cts${i}"></span><span class="fs sm">${svg(I.full)}</span></div>`).join('')}</div>` : ''}
      </div>` : cams.length ? `<div class="c"><h3>Kameras</h3><div class="duo n${cams.length}" style="margin-top:0">${cams.map((cam, i) => `<div class="cam" data-cam="${i}">${labels ? `<span class="tag">${esc(String(cam.name || '').toUpperCase())}</span>` : ''}<span class="play">${svg(I.play)}Antippen</span><span class="ts" id="cts${i}"></span></div>`).join('')}</div></div>` : '',
      actions: this._actions.length ? `<div class="c"><h3>Schnell<span class="r">antippen</span></h3><div class="acts">${this._actions.map((a, i) => `<button class="act" data-act="${i}" style="${a.wide ? 'grid-column:span 2' : ''}">${icon(a.icon, a.entity ? 'bulb' : 'power')}<span data-lbl>${esc(a.name || a.entity || '')}</span></button>`).join('')}</div></div>` : '',
      events: c.events === false ? '' : `<div class="c" id="evc" hidden><h3>Termine<span class="r">nächste ${Number((c.events || {}).count) || 3}</span></h3><div id="evrows"></div></div>`,
      people: this._people.length ? `<div class="c"><h3>Familie<span class="r" id="pall"></span></h3><div class="ppl" id="prows"></div></div>` : '',
      sensors: this._sensors.length ? `<div class="c"><h3>Türen &amp; Bewegung<span class="r" id="sall"></span></h3><div class="grid2" id="srows"></div></div>` : '',
      trips: c.trips === false ? '' : `<div class="c" id="tripc" hidden><h3>Fahrzeit ab Home<span class="r">jetzt · zu üblich</span></h3><div id="trows"></div></div>`,
      fuel: c.fuel === false ? '' : `<div class="c" id="fuelc" hidden><h3 id="fuelh"></h3><div class="fuel" id="frows"></div><div class="hint" id="fhint"></div></div>`,
      weather: !c.weather ? '' : `<div class="c" id="wxc" hidden><h3>Wetter<span class="r">Regen 12 Std.</span></h3><div class="wx"><div id="wxi"></div><div class="t num" id="wxt"></div><p id="wxs"></p></div><div class="rain" id="wxr"></div><div class="rx"><span>jetzt</span><span>+6 Std.</span><span>+12 Std.</span></div></div>`,
      energy: c.energy ? `<div class="c"><h3>Energie<span class="r" id="enr"></span></h3><div class="en" id="enrows"></div></div>` : '',
    };
    const order = Array.isArray(c.order) ? c.order : ['door', 'sensors', 'people', 'actions', 'events', 'trips', 'fuel', 'weather', 'energy'];

    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="wrap">
      <div class="c"><div class="head"><div class="badge" id="badge"></div><div class="htxt"><div class="ttl" id="ttl"></div><div class="sub" id="sub"></div></div>
        ${c.clock === true ? '<div class="time"><small id="tdate"></small><b class="num" id="tclock"></b></div>' : ''}</div><div class="chips" id="chips"></div></div>
      ${order.map((k) => sec[k] || '').join('')}
      <div class="foot">${TAG} ${VERSION}</div>
    </div>
    <div class="over" id="over" hidden>
      <div class="ocam" id="ocam" data-cam="over"><span class="play">${svg(I.play)}Antippen für Livebild</span><span class="zh" id="ozh">Tippen: ganzes Bild / füllend</span></div><div class="shade"></div>
      <div class="top"><div class="bell" id="obell">${svg(I.bell)}</div><div><h2 id="otitle"></h2><p id="osub"></p></div><button class="x snd" id="osnd" aria-label="Ton"></button><button class="x" id="oclose" aria-label="Schließen">${svg(I.close)}</button></div>
      <div class="panel">
        ${door && door.open ? `<div class="slide door-only" id="slide"><div class="k" id="knob">${svg(I.key)}</div><span id="slbl">Zum Öffnen schieben →</span></div>` : ''}
        <div class="rb" id="orb">${door && door.light ? `<button class="door-only" data-do="light" id="olight">${svg(I.bulb)}Licht</button>` : ''}${door && door.night ? `<button class="door-only" data-do="night">${svg(I.moon)}Nachtsicht</button>` : ''}<button id="oclose2">${svg(I.close)}Schließen</button></div>
        <p class="rnote door-only">${door && door.open ? 'Die Tür öffnet nur per Schieben, damit in der Tasche nichts aus Versehen passiert.' : ''}</p>
      </div>
    </div>`;

    const root = this.shadowRoot;
    const $ = (id) => root.getElementById(id);
    this._el = {};
    for (const id of ['badge', 'ttl', 'sub', 'tdate', 'tclock', 'chips', 'dring', 'dlight', 'srows', 'sall', 'prows', 'pall', 'tripc', 'trows', 'fuelc', 'fuelh', 'frows', 'fhint', 'wxc', 'wxi', 'wxt', 'wxs', 'wxr', 'enrows', 'enr', 'evc', 'evrows', 'over', 'ocam', 'otitle', 'osub', 'osnd', 'obell', 'ozh', 'orb', 'slide', 'knob', 'slbl', 'olight']) this._el[id] = $(id);
    this._cams = { door };
    cams.forEach((cam, i) => (this._cams[i] = cam));
    root.querySelectorAll('.wrap [data-cam]').forEach((box) => this._mount(box, this._cams[box.dataset.cam], { live: box.dataset.cam === 'door' ? door.live !== false : !!this._cams[box.dataset.cam].live }));
    // webrtc-camera wird oft erst nach dieser Karte geladen
    if (!customElements.get('webrtc-camera') && [door, ...cams].some((x) => x && x.stream) && customElements.whenDefined) {
      const gen = (this._gen = (this._gen || 0) + 1);
      customElements.whenDefined('webrtc-camera').then(() => { if (gen === this._gen && this._built) this._build(); });
    }
    root.addEventListener('click', (ev) => this._onClick(ev));
    $('oclose').addEventListener('click', () => this._closeOver());
    $('osnd').addEventListener('click', () => this._toggleSound());
    $('oclose2').addEventListener('click', () => this._closeOver());
    if (this._el.slide) this._wireSlide();
    this._ringSeen = door && door.doorbell ? eventTime(h.states[door.doorbell]) : null;
    this._update();
  }

  /** Livebild (webrtc-camera) oder Bild aus Home Assistant in ein Feld setzen. */
  _mount(box, cam, { live = true, muted = true, fit = 'cover' } = {}) {
    if (!cam) return null;
    let el = null;
    // Nur ein go2rtc-Name, kein Bild aus Home Assistant: dann immer über WebRTC.
    if ((live || !(cam.camera || cam.image)) && customElements.get('webrtc-camera') && (cam.stream || cam.camera)) {
      el = document.createElement('webrtc-camera');
      try {
        const cfg = { type: 'custom:webrtc-camera', muted, ui: false, intersection: 0, style: fit === 'contain' ? WEBRTC_STYLE.replace('object-fit:cover', 'object-fit:contain') : WEBRTC_STYLE };
        if (cam.stream) cfg.url = cam.stream;
        if (cam.camera) cfg.entity = cam.camera;
        if (cam.camera) cfg.poster = cam.camera;
        el.setConfig(cfg);
        el.hass = this._hass;
        this._lives.push(el);
      } catch (e) {
        el = null;
      }
    }
    if (!el && (cam.camera || cam.image)) {
      el = document.createElement('img');
      el.alt = cam.name || '';
      el.dataset.entity = cam.camera || cam.image;
      el.dataset.mode = live ? 'stream' : 'still';
      this._pictures.push(el);
      this._setPicture(el, true);
    }
    if (!el) {
      const n = document.createElement('div');
      n.className = 'none';
      n.textContent = cam.stream ? 'Livebild braucht die Karte „WebRTC Camera“ (HACS)' : 'Keine Kamera eingetragen';
      box.prepend(n);
      return null;
    }
    el.classList.add('live');
    box._t0 = Date.now();
    box.prepend(el);
    return el;
  }

  _setPicture(img, force = false) {
    const st = this._hass && this._hass.states[img.dataset.entity];
    const pic = st && st.attributes && st.attributes.entity_picture;
    if (!pic) return;
    let url = pic;
    if (img.dataset.mode === 'stream' && pic.includes('/api/camera_proxy/')) url = pic.replace('/api/camera_proxy/', '/api/camera_proxy_stream/');
    else if (String(img.dataset.entity).startsWith('camera.') && !pic.startsWith('data:')) url = `${pic}${pic.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / PICTURE_REFRESH_MS)}`;
    if (force || img.dataset.url !== url) {
      img.dataset.url = url;
      img.src = url;
    }
  }

  _refreshPictures() {
    if (document.hidden) return;
    (this._pictures || []).forEach((img) => { if (img.isConnected && img.dataset.mode === 'still') this._setPicture(img); });
  }

  // ------------------------------------------------------------ Bedienung

  _call(call) {
    return this._hass.callService(call.domain, call.service, call.data || {}, call.target);
  }

  _doorAction(kind) {
    const d = this._config.door || {};
    if (kind === 'light' && d.light) return this._call(actionCall({ entity: d.light }));
    if (kind === 'night' && d.night) return this._call(actionCall({ entity: d.night }));
    if (kind === 'open' && d.open) return this._call(actionCall({ entity: d.open }));
    return null;
  }

  _onClick(ev) {
    const path = ev.composedPath();
    const find = (attr) => path.find((n) => n.dataset && n.dataset[attr] !== undefined);
    const doEl = find('do');
    if (doEl) {
      // Öffnen geht nie direkt: erst das Vollbild mit Schieberegler.
      if (doEl.dataset.do === 'open') this._openOver('door');
      else this._doorAction(doEl.dataset.do);
      return;
    }
    const act = find('act');
    if (act) return this._onAction(act, this._actions[Number(act.dataset.act)]);
    const cam = find('cam');
    // iPhone (z. B. Stromsparmodus) startet Videos nicht von selbst: Antippen startet sie.
    if (cam && cam.classList.contains('paused') && this._playIn(cam)) return;
    if (cam && cam.dataset.cam === 'door') return this._openOver('door');
    if (cam && cam.dataset.cam === 'over') { cam.classList.toggle('fill'); this._fitOver(); return; }
    if (cam && /^\d+$/.test(cam.dataset.cam)) this._openOver('cam', Number(cam.dataset.cam));
  }

  /** Ton im Vollbild an/aus. Antippen ist eine Nutzer-Geste, damit lässt iOS den Ton zu. */
  _toggleSound(force) {
    const o = this._el;
    const v = this._videoIn(o.ocam);
    const on = force !== undefined ? force : !(v && !v.muted);
    if (v) {
      v.muted = !on;
      if (on) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    }
    this._sndIcon(on);
  }

  _sndIcon(on) {
    const o = this._el;
    if (o.osnd._on === on) return;
    o.osnd._on = on;
    o.osnd.classList.toggle('on', on);
    o.osnd.innerHTML = svg(on ? I.sound : I.mute);
    o.osnd.setAttribute('aria-label', on ? 'Ton aus' : 'Ton an');
  }

  /** Vollbild: Video ganz zeigen (contain) oder füllend (cover). */
  _fitOver() {
    const o = this._el;
    const v = this._videoIn(o.ocam);
    if (v) v.style.objectFit = o.ocam.classList.contains('fill') ? 'cover' : 'contain';
    clearTimeout(this._zhT);
    o.ozh.hidden = false;
    this._zhT = setTimeout(() => { o.ozh.hidden = true; }, 2500);
  }

  _videoIn(box) {
    const el = box && box.querySelector('webrtc-camera');
    if (!el) return null;
    return el.video || (el.shadowRoot && el.shadowRoot.querySelector('video')) || null;
  }

  _playIn(box) {
    const v = this._videoIn(box);
    if (!v) return false;
    if (box.dataset.cam !== 'over') v.muted = true;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
    box.classList.remove('paused');
    return true;
  }

  /** Steht ein Livebild still (kein Autoplay), Hinweis „Antippen“ zeigen. */
  _checkPaused() {
    const root = this.shadowRoot;
    if (!root) return;
    root.querySelectorAll('.cam, .ocam').forEach((box) => {
      const v = this._videoIn(box);
      if (v && v.controls) v.controls = false; // kein großer iOS-Play-Knopf, eigener Hinweis
      if (v && box === this._el.ocam) this._sndIcon(!v.muted);
      box.classList.toggle('paused', !!(v && v.paused && !v.ended && (Date.now() - (box._t0 || (box._t0 = Date.now()))) > 2500));
    });
  }

  _onAction(btn, a) {
    if (!a) return;
    const lbl = btn.querySelector('[data-lbl]');
    const ask = a.confirm !== undefined ? a.confirm : !a.entity;
    if (ask && !btn.classList.contains('ask')) {
      btn.classList.add('ask');
      lbl.textContent = 'Nochmal tippen';
      clearTimeout(btn._t);
      btn._t = setTimeout(() => { btn.classList.remove('ask'); lbl.textContent = a.name || a.entity; }, 3000);
      return;
    }
    clearTimeout(btn._t);
    btn.classList.remove('ask');
    Promise.resolve(this._call(actionCall(a))).then(() => {
      if (!ask) return;
      btn.classList.add('done');
      lbl.textContent = 'Erledigt';
      btn._t = setTimeout(() => { btn.classList.remove('done'); lbl.textContent = a.name || a.entity; }, 2000);
    }).catch((e) => { lbl.textContent = 'Fehler'; console.warn(TAG, e); btn._t = setTimeout(() => { lbl.textContent = a.name || a.entity; }, 3000); });
  }

  _wireSlide() {
    const { slide, knob, slbl } = this._el;
    let x0 = null;
    let max = 0;
    const set = (dx) => { knob.style.transform = `translateX(${dx}px)`; };
    knob.addEventListener('pointerdown', (e) => {
      x0 = e.clientX;
      max = slide.clientWidth - knob.offsetWidth - 10;
      knob.classList.add('drag');
      knob.setPointerCapture(e.pointerId);
    });
    knob.addEventListener('pointermove', (e) => { if (x0 !== null) set(Math.max(0, Math.min(max, e.clientX - x0))); });
    const end = (e) => {
      if (x0 === null) return;
      const dx = Math.max(0, Math.min(max, e.clientX - x0));
      x0 = null;
      knob.classList.remove('drag');
      if (max > 0 && dx >= max * 0.9) {
        set(max);
        slbl.textContent = 'Wird geöffnet …';
        Promise.resolve(this._doorAction('open')).then(() => {
          slide.classList.add('ok');
          slbl.textContent = 'Tür geöffnet';
        }).catch(() => { slbl.textContent = 'Öffnen fehlgeschlagen'; }).finally(() => {
          setTimeout(() => { slide.classList.remove('ok'); slbl.textContent = 'Zum Öffnen schieben →'; set(0); }, 3000);
        });
      } else set(0);
    };
    knob.addEventListener('pointerup', end);
    knob.addEventListener('pointercancel', end);
  }

  /** Vollbild der Haustür: bei Klingeln von selbst, sonst über Öffnen oder Antippen des Bildes. */
  _openOver(reason, idx) {
    const isCam = reason === 'cam';
    const d = isCam ? (this._config.cameras || [])[idx] : this._config.door;
    if (!d || !this._built) return;
    const o = this._el;
    [...o.ocam.children].forEach((n) => { if (!n.classList.contains('play') && !n.classList.contains('zh')) n.remove(); });
    o.ocam._t0 = 0;
    o.ocam.classList.remove('paused');
    this._lives = this._lives.filter((el) => el.isConnected);
    this._pictures = this._pictures.filter((el) => el.isConnected);
    o.ocam.classList.remove('fill');
    // Terrassen starten stumm (iOS spielt sonst nicht automatisch ab); Ton per Knopf oben.
    this._mount(o.ocam, d, { live: true, muted: isCam, fit: 'contain' });
    this._sndIcon(!isCam);
    o.over.classList.toggle('camv', isCam);
    o.obell.innerHTML = svg(isCam ? I.full : I.bell);
    const vis = isCam ? 1 : o.orb.children.length;
    o.orb.style.gridTemplateColumns = `repeat(${vis},1fr)`;
    const fallback = isCam ? `Kamera ${idx + 1}` : 'Haustür';
    o.otitle.textContent = reason === 'ring' ? 'Es hat geklingelt' : d.name || fallback;
    o.osub.textContent = `${d.name || fallback} · ${hhmm(new Date(this._now()))} · live`;
    this._fitOver();
    o.over.hidden = false;
    clearTimeout(this._overT);
    const secs = Number(d.popup_seconds !== undefined ? d.popup_seconds : 60);
    if (reason === 'ring' && secs > 0) this._overT = setTimeout(() => this._closeOver(), secs * 1000);
  }

  _closeOver() {
    clearTimeout(this._overT);
    const o = this._el;
    if (!o || !o.over) return;
    o.over.hidden = true;
    [...o.ocam.children].forEach((n) => { if (!n.classList.contains('play') && !n.classList.contains('zh')) n.remove(); });
    o.ocam._t0 = 0;
    o.ocam.classList.remove('paused');
    if (/klingel/i.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  }

  // ------------------------------------------------------------ Daten nachladen

  _kick() {
    this._loaded = Date.now();
    this._loadStats();
    this._subscribeForecast();
    this._loadWaste();
    this._loadEvents();
  }

  async _loadStats() {
    if (this._config.trips === false || !this._hass.callWS) return;
    const ids = findTrips(this._hass, this._config).map((t) => t.id);
    if (!ids.length) return;
    const now = new Date();
    try {
      const stats = await this._hass.callWS({ type: 'recorder/statistics_during_period', start_time: new Date(now.getTime() - 28 * 24 * HOUR).toISOString(), end_time: now.toISOString(), statistic_ids: ids, period: 'hour', types: ['mean'] });
      this._prof = {};
      for (const id of ids) this._prof[id] = buildProfile(stats && stats[id]);
      this._queue();
    } catch (e) {
      console.warn(`${TAG}: Statistik nicht geladen`, e);
    }
  }

  async _loadEvents() {
    if (this._config.events === false || !this._hass.callApi) return;
    const cals = calendarList(this._hass, this._config);
    if (!cals.length) return;
    const from = new Date(this._now() - 12 * HOUR);
    const to = new Date(this._now() + 60 * 24 * HOUR);
    const q = `start=${encodeURIComponent(from.toISOString())}&end=${encodeURIComponent(to.toISOString())}`;
    const res = await Promise.all(cals.map(async (cal) => {
      const st = this._hass.states[cal.entity];
      const name = cal.name || (st && st.attributes && st.attributes.friendly_name) || cal.entity;
      try {
        return { cal: { ...cal, name }, events: await this._hass.callApi('GET', `calendars/${cal.entity}?${q}`) };
      } catch (e) {
        return { cal: { ...cal, name }, events: [] };
      }
    }));
    this._events = res;
    this._queue();
  }

  async _loadWaste() {
    const id = this._config.waste_calendar;
    if (!id || !this._hass.callApi) return;
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const to = new Date(from.getTime() + 35 * 24 * HOUR);
    try {
      const raw = await this._hass.callApi('GET', `calendars/${id}?start=${encodeURIComponent(from.toISOString())}&end=${encodeURIComponent(to.toISOString())}`);
      this._waste = wasteFromCalendar(raw, this._now());
      this._queue();
    } catch (e) {
      console.warn(`${TAG}: Müllkalender nicht lesbar`, e);
    }
  }

  _weatherId() {
    const w = this._config.weather;
    if (!w) return null; // Standard aus: Wetter-Apps hat jedes Handy
    if (typeof w === 'string') return w;
    if (w && w.entity) return w.entity;
    return Object.keys(this._hass.states).find((id) => id.startsWith('weather.')) || null;
  }

  _subscribeForecast() {
    const id = this._weatherId();
    const conn = this._hass.connection;
    if (!id || !conn || !conn.subscribeMessage || this._unsubFc) return;
    this._unsubFc = conn.subscribeMessage((msg) => { this._fc = msg && msg.forecast; this._queue(); }, { type: 'weather/subscribe_forecast', forecast_type: 'hourly', entity_id: id }).catch((e) => { console.warn(`${TAG}: Vorhersage nicht geladen`, e); this._unsubFc = null; return null; });
  }

  // ------------------------------------------------------------ Anzeige

  _update() {
    const h = this._hass;
    const c = this._config;
    const e = this._el;
    const now = this._now();
    const dark = c.theme === 'dark' || (c.theme === 'auto' && h.themes && h.themes.darkMode);
    this.setAttribute('data-theme', dark ? 'dark' : 'light');
    const d = new Date(now);
    if (e.tdate) e.tdate.textContent = `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
    if (e.tclock) e.tclock.textContent = hhmm(d);

    // Klingel
    const door = c.door || {};
    const ringAt = door.doorbell ? eventTime(h.states[door.doorbell]) : null;
    if (ringAt && this._ringSeen !== undefined && ringAt !== this._ringSeen) {
      if (door.popup !== false && now - ringAt < 90000) this._openOver('ring');
    }
    this._ringSeen = ringAt;
    if (e.dring) e.dring.textContent = ringAt ? `zuletzt geklingelt ${clock(ringAt, now)}` : '';
    if (e.dlight) e.dlight.classList.toggle('on', actionOn(h, { entity: door.light }));
    if (e.olight) e.olight.classList.toggle('on', actionOn(h, { entity: door.light }));

    // Melder + Kopf
    const rows = this._sensors.map((s) => ({ ...s, name: s.name || (h.states[s.entity] && h.states[s.entity].attributes.friendly_name) || s.entity, st: sensorStatus(s.entity, h.states[s.entity], now, { kind: s.kind }) }));
    if (e.srows) {
      e.srows.innerHTML = rows.map((r) => `<div class="st ${r.st.tone}"><div class="ico">${svg(sensorIcon(r))}</div><div><b>${esc(r.name)}</b><span>${esc(r.st.text)}</span></div></div>`).join('');
      const open = rows.filter((r) => r.st.kind === 'contact' && r.st.active).length;
      e.sall.textContent = rows.some((r) => r.st.kind === 'contact') ? (open ? `${open} offen` : 'alles zu') : '';
    }
    if (e.prows) {
      const ps = this._people.map((p) => {
        const st = h.states[p.entity];
        const name = p.name || (st && st.attributes.friendly_name) || p.entity;
        return { name, pic: st && st.attributes.entity_picture, s: personStatus(st, now) };
      });
      e.prows.innerHTML = ps.map((p) => `<div class="pp ${p.s.tone}"><div class="av"${p.pic ? ` style="background-image:url('${esc(p.pic)}')"` : ''}>${p.pic ? '' : esc(p.name.charAt(0).toUpperCase())}</div><div><b>${esc(p.name)}</b><span class="w">${esc(p.s.text)}</span>${p.s.since ? `<span>${esc(p.s.since)}</span>` : ''}</div></div>`).join('');
      const n = ps.filter((p) => p.s.home).length;
      e.pall.textContent = n === ps.length ? 'alle zu Hause' : n ? `${n} zu Hause` : 'niemand zu Hause';
    }
    const hs = headStatus(rows, { ringAt, now, ringInSub: !door.camera && !door.stream });
    e.badge.className = `badge ${hs.tone}`;
    e.badge.innerHTML = svg(hs.tone === 'ring' ? I.bell : hs.tone === 'bad' ? I.warn : hs.tone === 'motion' ? I.walk : I.house);
    e.ttl.textContent = hs.title;
    e.sub.textContent = hs.sub || (door.name ? `niemand an der ${door.name}` : '');
    e.chips.innerHTML = hints(h, c, now, this._waste).map((x) => `<span class="pill ${x.tone}">${icon(x.icon, 'info')}${esc(x.text)}</span>`).join('');

    // Kameras klein: Bewegung
    (c.cameras || []).slice(0, 2).forEach((cam, i) => {
      const ts = this.shadowRoot.getElementById(`cts${i}`);
      if (!ts) return;
      const st = cam.motion ? sensorStatus(cam.motion, h.states[cam.motion], now, { kind: 'motion' }) : null;
      ts.className = `ts${st && st.active ? ' motion' : ''}`;
      ts.textContent = !st ? '' : st.active ? 'Bewegung' : st.since ? `ruhig · ${clock(st.since, now)}` : 'ruhig';
      ts.hidden = !st;
    });

    // Knöpfe
    this.shadowRoot.querySelectorAll('[data-act]').forEach((b) => b.classList.toggle('on', actionOn(h, this._actions[Number(b.dataset.act)])));

    this._updEvents(now);
    this._updTrips(now);
    this._updFuel();
    this._updWeather(now);
    this._updEnergy();
  }

  _updEvents(now) {
    const e = this._el;
    if (!e.evc) return;
    const n = Number((this._config.events || {}).count) || 3;
    const list = this._events ? nextEvents(this._events, now, n) : [];
    e.evc.hidden = !list.length;
    e.evrows.innerHTML = list.map((ev) => `<div class="ev"><div class="when"><b>${esc(dayLabel(ev.start, now))}</b><small class="num">${ev.allDay ? 'ganztägig' : ev.running ? `bis ${hhmm(ev.end)}` : hhmm(ev.start)}</small></div>
      <div class="n"><b>${esc(ev.title)}</b><small>${esc([ev.where, ev.cal].filter(Boolean).join(' · '))}</small></div></div>`).join('');
  }

  _updTrips(now) {
    const e = this._el;
    if (!e.tripc) return;
    const trips = findTrips(this._hass, this._config);
    e.tripc.hidden = !trips.length;
    if (!trips.length) return;
    const date = new Date(now);
    e.trows.innerHTML = trips.map((t) => {
      const cur = minutes(this._hass.states[t.id]);
      const typ = this._prof && this._prof[t.id] ? typicalAt(this._prof[t.id], date) : null;
      const lv = level(cur, typ);
      const pill = typ === null || cur === null ? '' : `<span class="pill ${lv === 'good' ? '' : lv}">${esc(deltaText(cur, typ))}</span>`;
      const sub = [t.route, typ !== null && lv !== 'good' ? `üblich ${Math.round(typ)}` : ''].filter(Boolean).join(' · ');
      return `<div class="trip"><div class="n"><b>${esc(t.name)}</b><small>${esc(sub || ' ')}</small></div><div class="v num">${cur === null ? '–' : Math.round(cur)}<small>min</small></div><div class="d">${pill}</div></div>`;
    }).join('');
  }

  _updFuel() {
    const e = this._el;
    if (!e.fuelc) return;
    const f = this._config.fuel || {};
    const fuel = f.fuel || 'e10';
    const liters = Number(f.liters) || 60;
    const all = stations(this._hass, fuel);
    if (Number(f.count) > 1) return this._updFuelList(all, f, fuel, liters);
    const { fav, cheap } = fuelPick(all, f.favorite);
    const list = [fav, cheap].filter(Boolean);
    e.fuelc.hidden = !list.length;
    if (!list.length) return;
    e.fuelh.innerHTML = `Tanken · ${esc(FUELS[fuel] || fuel)}<span class="r">${liters} L</span>`;
    e.frows.className = `fuel n${list.length}`;
    const tile = (s, label) => {
      const p = splitPrice(s.price);
      return `<div class="f"><small>${label}</small><b class="num">${p.main}<sup>${p.sup}</sup></b><span>${euro(s.price * liters)}${s.open === false ? ' · zu' : s.open ? ' · offen' : ''}</span>${s.street ? `<span>${esc(s.street)}</span>` : ''}</div>`;
    };
    e.frows.innerHTML = (fav ? tile(fav, `${svg(I.star)}${esc(fav.name)}`) : '') + (cheap ? tile(cheap, `günstigste: ${esc(cheap.name)}`) : '');
    const diff = fav && cheap ? Math.round((fav.price - cheap.price) * 100) : null;
    e.fhint.innerHTML = diff === null ? '' : diff > 0 ? `${esc(fav.name)} ist <b style="color:var(--warn)">${diff} ct teurer</b> als die günstigste` : `${esc(fav.name)} ist gerade <b>am günstigsten</b>`;
  }

  /** Liste: die günstigsten n, Lieblingstankstelle immer dabei. */
  _updFuelList(all, f, fuel, liters) {
    const e = this._el;
    const rows = fuelList(all, f.favorite, Number(f.count));
    e.fuelc.hidden = !rows.length;
    if (!rows.length) return;
    e.fuelh.innerHTML = `Tanken · ${esc(FUELS[fuel] || fuel)}<span class="r">${liters} L</span>`;
    e.frows.className = 'flist';
    const best = rows[0].price;
    e.frows.innerHTML = rows.map((s) => {
      const p = splitPrice(s.price);
      const d = Math.round((s.price - best) * 100);
      return `<div class="fr${s.fav ? ' fav' : ''}"><div class="n"><b>${s.fav ? svg(I.star) : ''}${esc(s.name)}</b><small>${esc(s.street || '')}${s.open === false ? ' · zu' : ''}</small></div>
        <div class="p"><b class="num">${p.main}<sup>${p.sup}</sup></b><small class="num">${euro(s.price * liters)}</small></div>
        <div class="d">${d <= 0 ? '<span class="pill good">günstigste</span>' : `<span class="pill">+${d} ct</span>`}</div></div>`;
    }).join('');
    e.fhint.innerHTML = '';
  }

  _updWeather(now) {
    const e = this._el;
    if (!e.wxc) return;
    const id = this._weatherId();
    const s = id && this._hass.states[id];
    e.wxc.hidden = !usable(s);
    if (!usable(s)) return;
    const a = s.attributes || {};
    const t = Number(a.temperature);
    e.wxt.textContent = Number.isFinite(t) ? `${Math.round(t)}°` : '–';
    e.wxi.innerHTML = /rain|pour|snow/.test(s.state) ? `<svg viewBox="0 0 48 48" width="44" height="44" style="width:44px;height:44px"><path d="M12 30h24a8 8 0 0 0 0-16 11 11 0 0 0-21 3 6.5 6.5 0 0 0-3 13z" fill="var(--border)"/><path d="M16 35l-2 6m9-6-2 6m9-6-2 6" stroke="var(--rain)" stroke-width="3" stroke-linecap="round"/></svg>`
      : /sunny|clear/.test(s.state) ? `<svg viewBox="0 0 48 48" width="44" height="44" style="width:44px;height:44px"><circle cx="24" cy="24" r="10" fill="var(--accent)"/></svg>`
        : `<svg viewBox="0 0 48 48" width="44" height="44" style="width:44px;height:44px"><circle cx="18" cy="18" r="9" fill="var(--accent)"/><path d="M14 38h22a8 8 0 0 0 0-16 11 11 0 0 0-21 3 6.5 6.5 0 0 0-1 13z" fill="var(--border)"/></svg>`;
    const fc = (this._fc || []).filter((x) => Date.parse(x.datetime) >= now - HOUR).slice(0, 12);
    const temps = fc.map((x) => Number(x.temperature)).filter(Number.isFinite);
    const feels = Number(a.apparent_temperature);
    const line2 = [Number.isFinite(feels) ? `gefühlt ${Math.round(feels)}°` : '', temps.length ? `12 Std. ${Math.round(Math.min(...temps))}° bis ${Math.round(Math.max(...temps))}°` : ''].filter(Boolean).join(' · ');
    e.wxs.innerHTML = `${esc(rainText(fc, now) || CONDITIONS[s.state] || s.state)}<small>${esc(line2)}</small>`;
    const mm = fc.map((x) => Number(x.precipitation) || 0);
    const top = Math.max(2, ...mm);
    e.wxr.innerHTML = fc.length ? mm.map((v) => `<i style="height:${Math.max(2, (v / top) * 100)}%;${v < 0.1 ? 'opacity:.25' : ''}"></i>`).join('') : '';
  }

  _updEnergy() {
    const e = this._el;
    const en = this._config.energy;
    if (!e.enrows || !en) return;
    const st = (id) => (id ? this._hass.states[id] : null);
    const cells = [];
    const pv = kw(st(en.pv));
    const house = kw(st(en.house));
    const grid = kw(st(en.grid));
    if (en.pv) cells.push(`<div><small>PV</small><b class="num">${kwText(pv)}</b></div>`);
    if (en.house) cells.push(`<div><small>Haus</small><b class="num">${kwText(house)}</b></div>`);
    if (en.battery) {
      const v = parseFloat(st(en.battery) && st(en.battery).state);
      cells.push(`<div><small>Speicher</small><b class="num good">${Number.isFinite(v) ? `${Math.round(v)} %` : '–'}</b><div class="soc"><i style="width:${Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0}%"></i></div></div>`);
    }
    if (en.grid) cells.push(`<div><small>${grid !== null && grid < 0 ? 'Einspeisung' : 'Netz'}</small><b class="num">${kwText(grid === null ? null : Math.abs(grid))}</b></div>`);
    e.enrows.innerHTML = cells.join('');
    e.enr.textContent = pv !== null && house !== null ? (pv > house ? 'Überschuss' : 'Bedarf aus Speicher/Netz') : '';
  }
}

if (!customElements.get(TAG)) customElements.define(TAG, HaMobilCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((x) => x.type === TAG)) {
  window.customCards.push({ type: TAG, name: TAG, description: 'Mobil-Karte fürs iPhone: Haustür, Schnell-Knöpfe, Türen, Fahrzeit, Tanken, Wetter, Energie.', preview: false });
}
console.info(`%c ${TAG} %c ${VERSION} `, 'background:#16202A;color:#fff;border-radius:3px 0 0 3px', 'background:#F2B544;color:#16202A;border-radius:0 3px 3px 0');

})();
