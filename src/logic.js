// Reine Logik ohne DOM: Entitäten finden und auswerten. Wird mit card.js zu dist/ha-mobil-card.js gebündelt.

export const HOUR = 3600000;
const toMs = (t) => (typeof t === 'number' ? (t < 1e11 ? t * 1000 : t) : Date.parse(t));
export const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const toEntry = (x) => (typeof x === 'string' ? { entity: x } : x && typeof x === 'object' ? { ...x, entity: x.entity || x.entity_id } : null);
const BAD = new Set(['unavailable', 'unknown', '', 'none']);

/** Ein Wert ist nutzbar (nicht unavailable/unknown). */
export const usable = (s) => !!s && !BAD.has(String(s.state).toLowerCase());

/** Uhrzeit oder „gestern 18:04“ / „Mo 18:04“ für ältere Zeitpunkte. */
export function clock(ms, now) {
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
export function sensorKind(id, state, hint) {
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
export function eventTime(state) {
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
export function sensorStatus(id, state, now, { kind, recentMs = 5 * 60000 } = {}) {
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
export function headStatus(rows, { ringAt = null, now, ringInSub = false }) {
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
export function peopleList(config) {
  return Array.isArray(config.people) ? config.people.map(toEntry).filter((e) => e && e.entity) : [];
}

/** Ort einer Person: „Zuhause“, Zonenname, „Unterwegs“ oder „kein Standort“, dazu „seit …“. */
export function personStatus(st, now) {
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

export function sensorList(config) {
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
export function hints(hass, config, now, extra) {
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
export function wasteDays(state, attributes, now) {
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
export function wasteFromCalendar(raw, now) {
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
export function wasteHint(items, now, maxDays = 7) {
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
export function calendarList(hass, config) {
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
export function nextEvents(byCal, now, count = 3) {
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
export function dayLabel(d, now) {
  const diff = Math.round((startOfDay(d) - startOfDay(now)) / 86400000);
  if (diff <= 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  return `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
}

// ---------------------------------------------------------------- Schnell-Knöpfe

/** Knöpfe aus der Konfiguration oder sinnvolle Vorgaben (Rollläden, Lichter), je nachdem was es gibt. */
export function actionList(hass, config) {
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
export function actionOn(hass, a) {
  if (!a.entity) return false;
  const s = hass.states[a.entity];
  return !!s && ['on', 'open', 'home', 'playing', 'unlocked'].includes(String(s.state));
}

/** Dienst-Aufruf eines Knopfes: { domain, service, data, target }. Ohne Dienst wird die Entität umgeschaltet. */
export function actionCall(a) {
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
export function shortName(name, entityId = '') {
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
export function findTrips(hass, config = {}) {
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

export const weekday = (d) => (d.getDay() + 6) % 7;

/** Stundenmittel (recorder) zu Wochenprofil [7][24] mitteln. */
export function buildProfile(stats) {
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

export function typicalAt(profile, date) {
  if (!profile) return null;
  const v = profile.cell[weekday(date)][date.getHours()];
  return v !== null ? v : profile.hour[date.getHours()];
}

/** Vergleich mit üblich: good | warn | bad | none (wie ha-waze-card). */
export function level(cur, typ) {
  if (cur === null || typ === null || typ === undefined || typ <= 0) return 'none';
  const r = cur / typ;
  const d = cur - typ;
  if (r >= 1.35 && d >= 5) return 'bad';
  if (r >= 1.15 && d >= 2) return 'warn';
  return 'good';
}

export function deltaText(cur, typ) {
  if (cur === null || typ === null || typ === undefined) return '';
  const d = Math.round(cur - typ);
  if (d >= 1) return `+${d} min`;
  if (d <= -1) return `−${-d} min`;
  return 'wie üblich';
}

export function minutes(state) {
  if (!usable(state)) return null;
  const v = parseFloat(state.state);
  return Number.isFinite(v) ? v : null;
}

// ---------------------------------------------------------------- Tanken (Tankerkönig)

export const FUELS = { e10: 'Super E10', e5: 'Super E5', diesel: 'Diesel' };

export function fuelOf(entityId, attrs = {}) {
  const f = String(attrs.fuel_type || '').toLowerCase();
  if (FUELS[f]) return f;
  const id = String(entityId);
  if (/_e10(_\d+)?$/.test(id)) return 'e10';
  if (/_diesel(_\d+)?$/.test(id)) return 'diesel';
  if (/_(super|e5|super_e5)(_\d+)?$/.test(id)) return 'e5';
  return null;
}

const BRANDS = { ESSO: 'Esso', ARAL: 'Aral', SHELL: 'Shell', CLASSIC: 'Classic', BFT: 'bft', STAR: 'star', AGIP: 'Agip', TOTAL: 'Total', TOTALENERGIES: 'TotalEnergies', AVIA: 'Avia', JET: 'JET', Q1: 'Q1', REWE: 'REWE', HEM: 'HEM' };
export const brandName = (b) => (String(b || '').trim() ? BRANDS[String(b).trim().toUpperCase()] || String(b).trim() : '');
export function niceStreet(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  if (!t || t !== t.toUpperCase() || !/[A-ZÄÖÜ]{3}/.test(t)) return t;
  return t.toLowerCase().replace(/(^|[\s\-(/])([a-zäöüß])/g, (m, a, c) => a + c.toUpperCase());
}

export function price(state) {
  if (!usable(state)) return null;
  const v = parseFloat(state.state);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** 1.689 → { main: '1,68', sup: '9' } */
export function splitPrice(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return { main: '–', sup: '' };
  const s = (Math.round(v * 1000) / 1000).toFixed(3);
  return { main: s.slice(0, -1).replace('.', ','), sup: s.slice(-1) };
}
export const euro = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : `${v.toFixed(2).replace('.', ',')} €`);

/** Tankstellen der Integration Tankerkönig für eine Sorte: [{ id, name, street, price, open }]. */
export function stations(hass, fuel = 'e10') {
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
export function fuelPick(list, favorite) {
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
export function fuelList(list, favorite, count = 3) {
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
export function rainText(hours, now) {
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

export const CONDITIONS = {
  'clear-night': 'Klar', cloudy: 'Bewölkt', exceptional: 'Unwetter', fog: 'Nebel', hail: 'Hagel', lightning: 'Gewitter',
  'lightning-rainy': 'Gewitter', partlycloudy: 'Teils bewölkt', pouring: 'Starkregen', rainy: 'Regen', snowy: 'Schnee',
  'snowy-rainy': 'Schneeregen', sunny: 'Sonnig', windy: 'Windig', 'windy-variant': 'Windig',
};

// ---------------------------------------------------------------- Energie

/** Zahl und Einheit einer Leistung in kW. W wird umgerechnet. */
export function kw(state) {
  if (!usable(state)) return null;
  const v = parseFloat(state.state);
  if (!Number.isFinite(v)) return null;
  const u = String((state.attributes || {}).unit_of_measurement || 'W');
  return /^kW$/i.test(u) ? v : /^MW$/i.test(u) ? v * 1000 : v / 1000;
}
export const kwText = (v) => (v === null ? '–' : `${(Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v)).toString().replace('.', ',')} kW`);
