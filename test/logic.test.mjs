import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sensorStatus, headStatus, hints, actionList, actionCall, findTrips, level, deltaText, stations, fuelPick, fuelList, splitPrice, rainText, kw, clock } from '../src/logic.js';
import { makeHass, CONFIG, NOW } from './fixture.mjs';

const now = NOW.getTime();
const rowsOf = (h) => CONFIG.sensors.map((s) => ({ ...s, st: sensorStatus(s.entity, h.states[s.entity], now) }));

test('Tür zu, Bewegung jetzt, Klingel als Zeit', () => {
  const h = makeHass();
  assert.equal(sensorStatus('binary_sensor.haustuer_kontakt', h.states['binary_sensor.haustuer_kontakt'], now).text, 'zu');
  assert.equal(sensorStatus('binary_sensor.garten_links_bewegung', h.states['binary_sensor.garten_links_bewegung'], now).tone, 'motion');
  const ev = sensorStatus('event.tuerstation_klingel', h.states['event.tuerstation_klingel'], now);
  assert.equal(ev.kind, 'event');
  assert.equal(ev.text, '08:42');
  assert.equal(sensorStatus('binary_sensor.x', { state: 'unavailable', attributes: {} }, now).text, 'nicht erreichbar');
});

test('Kopf: offen schlägt Bewegung, Klingel schlägt alles', () => {
  assert.equal(headStatus(rowsOf(makeHass()), { now }).title, 'Bewegung Garten links');
  assert.equal(headStatus(rowsOf(makeHass({ open: true })), { now }).title, 'Terrassentür offen');
  assert.equal(headStatus(rowsOf(makeHass({ open: true })), { now, ringAt: now - 60000 }).tone, 'ring');
  const calm = rowsOf(makeHass()).map((r) => (r.st.kind === 'motion' ? { ...r, st: { ...r.st, active: false } } : r));
  assert.equal(headStatus(calm, { now }).title, 'Alles ruhig');
});

test('Hinweise: Müll morgen und Wäsche-Endzeit', () => {
  const t = hints(makeHass(), CONFIG, now).map((x) => x.text);
  assert.deepEqual(t, ['Morgen: Gelbe Tonne', 'Wäsche fertig 14:20']);
});

test('Knöpfe: Vorgaben nach vorhandenen Entitäten, Aufrufe', () => {
  const a = actionList(makeHass(), {});
  assert.deepEqual(a.map((x) => x.name), ['Rollläden zu', 'Rollläden auf', 'Alle Lichter aus']);
  assert.deepEqual(actionCall(a[0]), { domain: 'cover', service: 'close_cover', data: {}, target: { entity_id: 'all' } });
  assert.equal(actionCall({ entity: 'button.x' }).service, 'press');
  assert.equal(actionCall({ entity: 'light.x' }).service, 'toggle');
});

test('Fahrzeit: drei nächste Ziele ohne Autobahnkreuz', () => {
  const t = findTrips(makeHass(), {});
  assert.deepEqual(t.map((x) => x.name), ['Schule', 'Büro', 'Flughafen']);
  assert.equal(level(41, 30), 'bad');
  assert.equal(deltaText(23, 19), '+4 min');
  assert.equal(deltaText(12, 12.2), 'wie üblich');
});

test('Tanken: Favorit und günstigste geöffnete', () => {
  const { fav, cheap } = fuelPick(stations(makeHass(), 'e10'), 'Lindenallee');
  assert.equal(fav.name, 'Q1');
  assert.equal(cheap.name, 'Aral'); // JET ist billiger, aber zu
  assert.deepEqual(splitPrice(1.689), { main: '1,68', sup: '9' });
});

test('Wetter-Satz, Leistung, Uhrzeit', () => {
  const H = 3600000;
  const fc = (arr) => arr.map((p, i) => ({ datetime: new Date(now + i * H).toISOString(), precipitation: p }));
  assert.match(rainText(fc([0, 0, 0.5, 1]), now), /^Ab \d\d:\d\d Regen$/);
  assert.match(rainText(fc([1, 0.4, 0, 0]), now), /^Regen bis etwa/);
  assert.match(rainText(fc([0, 0, 0]), now), /^Trocken bis/);
  assert.equal(kw({ state: '3200', attributes: { unit_of_measurement: 'W' } }), 3.2);
  assert.equal(clock(now - 24 * H, now), 'gestern 10:16');
});

test('Ereignis ohne Zeitpunkt ist kein Fehler; offline Türen werden genannt', () => {
  assert.equal(sensorStatus('image.tuer_letzte_bewegung', { state: 'unknown', attributes: {} }, now).text, '–');
  const rows = [
    { name: 'Terrassentür', st: sensorStatus('binary_sensor.a', { state: 'unavailable', attributes: { device_class: 'door' } }, now) },
    { name: 'Garagentor', st: sensorStatus('binary_sensor.b', { state: 'unavailable', attributes: { device_class: 'door' } }, now) },
  ];
  assert.equal(headStatus(rows, { now }).sub, 'Terrassentür, Garagentor nicht erreichbar');
});

test('Fahrzeit: Ziele nach Namen in fester Reihenfolge', () => {
  const t = findTrips(makeHass(), { trips: { include: ['Flughafen', 'schule', 'Gibt es nicht'] } });
  assert.deepEqual(t.map((x) => x.name), ['Flughafen', 'Schule']);
});

test('Tanken: drei günstigste geöffnete, Favorit immer dabei', () => {
  const st = stations(makeHass(), 'e10');
  assert.deepEqual(fuelList(st, 'Lindenallee', 2).map((s) => [s.name, s.fav]), [['Aral', false], ['Q1', true]]);
  assert.deepEqual(fuelList(st, 'Lindenallee', 1).map((s) => s.name), ['Aral', 'Q1']);
  assert.deepEqual(fuelList(st, 'Ringstr', 2).map((s) => s.name), ['Aral', 'Q1', 'Shell']);
});
