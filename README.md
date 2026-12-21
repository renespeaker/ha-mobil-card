# Mobil-Karte fürs iPhone

Eine Home-Assistant-Karte für unterwegs, gebaut fürs iPhone hochkant (iPhone 15, 16, 17 mit 393 Punkten Breite, auf den Max-Modellen etwas breiter). Sie zeigt nur, was man auf dem Handy wirklich braucht: Ist zu Hause alles ruhig, wer steht an der Tür, wie lange dauert die Fahrt, und ein paar Knöpfe für den schnellen Zugriff.

<p>
<img src="docs/vorschau.png" width="260" alt="Vorschau hell">
<img src="docs/vorschau-dunkel.png" width="260" alt="Vorschau dunkel">
<img src="docs/vorschau-klingel.png" width="260" alt="Klingel-Vollbild">
</p>

*Vorschau mit ausgedachten Beispieldaten; Kamerabilder sind Platzhalter.*

Gleiches Aussehen wie die Wall-Panel-Karten (`ha-start2-card`, `ha-weather-card`, `ha-cam-card` …): gleiche Kopfzeile, Farben, Schrift und Kartenecken, hell und dunkel.

## Inhalt

- **Kopfzeile:** Aussage („Alles ruhig“, „Terrassentür offen“, „Bewegung Garten“, „Es hat geklingelt“), Datum und Uhrzeit, darunter Hinweise wie Müllabfuhr morgen oder „Wäsche fertig 14:20“ (Home Connect wird von selbst erkannt).
- **Haustür:** Livebild mit Öffnen, Licht und Nachtsicht, darunter bis zu zwei weitere Kameras klein mit Bewegung.
- **Schnell:** frei belegbare Knöpfe. Ohne Angabe: Rollläden zu/auf und alle Lichter aus, sofern es Rollläden und Lichter gibt. Knöpfe, die viel auf einmal schalten, brauchen ein zweites Antippen.
- **Termine:** die nächsten 3 Termine über alle Kalender hinweg.
- **Vollbild:** Haustür antippen zeigt das ganze Bild mit Öffnen-Regler, Terrassen- und andere Kameras öffnen sich ebenfalls groß. Im Vollbild wechselt Antippen zwischen ganzem Bild und füllend. Der Lautsprecher-Knopf oben schaltet den Ton ein und aus; Terrassen starten stumm, weil iOS sonst nicht automatisch abspielt. Kommt kein Ton, schickt der go2rtc-Stream vermutlich keinen Ton im Browser-Format: dann im go2rtc-Stream eine Quelle `ffmpeg:<streamname>#audio=opus` ergänzen.
- **Türen & Bewegung:** alle Melder auf einen Blick, offene Türen rot.
- **Familie:** wer ist zu Hause, wer unterwegs oder in einer Zone (Schule, Arbeit …) und seit wann.
- **Fahrzeit ab Home:** die drei nächsten Waze-Ziele (Autobahnkreuze ausgenommen), mit Abweichung vom Üblichen aus der Statistik der letzten 4 Wochen.
- **Tanken:** Lieblingstankstelle und günstigste geöffnete (Tankerkönig), Preis für eine Tankfüllung.
- **Wetter (nur mit `weather: true`):** Temperatur, Aussagesatz („Ab 13:00 Regen“) und Regen der nächsten 12 Stunden.
- **Energie:** PV, Haus, Speicher, Netz, wenn eingetragen.
- **Klingel-Vollbild:** öffnet sich beim Klingeln, solange die Seite offen ist, oder über eine Mitteilung (siehe unten). Die Tür öffnet nur per Schieben, damit in der Tasche nichts aus Versehen passiert. Es schließt sich nach 60 Sekunden von selbst.

Was nichts zu zeigen hat, blendet die Karte aus (keine Waze-Sensoren → keine Fahrzeit usw.).

## Installation

1. HACS → Benutzerdefinierte Repositories → `https://github.com/renespeaker/ha-mobil-card`, Typ „Dashboard“.
2. `ha-mobil-card` installieren, Seite neu laden.
3. Für Livebilder über go2rtc die Karte „WebRTC Camera“ aus HACS (wie bei `ha-cam-card`). Ohne sie zeigt die Karte das Bild von Home Assistant.

## Ansicht fürs Handy

Am besten ein eigenes Dashboard „Mobil“ mit einer Ansicht vom Typ **Panel**, dann füllt die Karte den Bildschirm. Beispiel: [`examples/mobil.yaml`](examples/mobil.yaml).

```yaml
type: panel
title: Mobil
path: mobil
cards:
  - type: custom:ha-mobil-card
    door:
      name: Haustür
      camera: camera.haustuer
      open: button.tuerstation_oeffnen      # Tür öffnen (nur per Schieben)
      night: button.tuerstation_nachtsicht
      light: light.eingang
      doorbell: event.tuerstation_klingel     # oder image.*_letztes_klingeln
    cameras:
      - name: Garten
        stream: garten                        # go2rtc-Name, keine Adresse mit Passwort
        motion: binary_sensor.garten_bewegung
    sensors:
      - entity: binary_sensor.terrassentuer
        name: Terrassentür
```

## Optionen

| Option | Bedeutung |
|---|---|
| `theme` | `auto` (Standard, folgt Home Assistant), `light`, `dark` |
| `door` | `name`, `camera` und/oder `stream`, `open`, `night`, `light`, `doorbell`, `popup` (Standard `true`), `popup_seconds` (60), `live` (`false` = Standbild statt Livebild) |
| `cameras` | bis zu 2 Einträge mit `name`, `camera` oder `stream`, `motion`, `live` (Standard Standbild alle 10 s, spart Datenvolumen) |
| `sensors` | Liste mit `entity`, `name`, optional `kind` (`contact`, `motion`, `event`). Ohne Angabe: Bewegungsmelder der Kameras |
| `actions` | Liste mit `name`, `icon` (`mdi:…` oder `blind`, `blindup`, `off`, `bulb`, `away`), dazu `entity` (wird umgeschaltet bzw. gedrückt) oder `service` + `target`/`data`. `confirm: true/false` (Standard: bei `service` ja), `wide: true` = doppelt breit |
| `hints` | Liste mit `entity`, `name`, `icon`. Sensoren mit Attribut `daysTo` (z. B. Waste Collection Schedule) erscheinen ab einem Tag vorher („Morgen: Gelbe Tonne“). `appliances: false` schaltet die Geräte-Endzeiten ab |
| `waste_calendar` | Kalender der Müllabfuhr (z. B. von Waste Collection Schedule); im Kopf steht die nächste Abholung („Müll morgen: Gelbe Tonne“), am Vortag gelb, am Abholtag rot |
| `waste` | Liste aus `entity`, `name`: Sensoren je Tonne, wenn es keinen Kalender gibt (erkennt `daysTo`, Zahl, Datum, „morgen“, „in 5 Tagen“). `waste_days` = wie weit voraus (Standard 7 Tage) |
| `events` | `false`; sonst `calendars` (Liste aus `entity`, `name`; Standard: alle `calendar.*` außer dem Müllkalender), `exclude`, `count` (Standard 3). Zeigt die nächsten Termine über alle Kalender |
| `trips` | `false`; `include` = Ziele nach Namen in dieser Reihenfolge (z. B. `[Schule, Büro]`); oder `entities` (Liste); dazu `names`, `count` (Standard 3 bzw. alle gewählten) |
| `fuel` | `false` oder `fuel` (`e10`, `e5`, `diesel`), `favorite` (Text aus Name/Straße oder Entität), `liters` (60), `count` (ab 2: Liste der günstigsten geöffneten, Favorit immer dabei) |
| `weather` | Standard aus (Wetter-Apps hat jedes Handy). `true` nimmt die erste `weather.*`, oder eine Wetter-Entität angeben |
| `energy` | `pv`, `house`, `battery` (%), `grid` (positiv = Bezug) |
| `clock` | `true` zeigt Datum und Uhrzeit oben rechts im Kopf (Standard: aus, das Handy zeigt die Uhr schon) |
| `labels` | `true` zeigt Namen und „LIVE“ auf den Kamerabildern (Standard: ohne Beschriftung) |
| `people` | Liste von `person.*` (oder `{entity, name}`): Bereich „Familie“ mit Ort (Zuhause, Zone, Unterwegs) und seit wann. Ohne Liste kein Bereich |
| `order` | Reihenfolge der Bereiche, Standard `[door, sensors, people, actions, events, trips, fuel, weather, energy]` |

## Klingel als Mitteilung aufs iPhone

Die Karte öffnet das Vollbild, wenn die Adresse auf `#klingel` endet. Mit der Home-Assistant-App:

```yaml
alias: Klingel aufs Handy
triggers:
  - trigger: state
    entity_id: event.tuerstation_klingel
actions:
  - action: notify.mobile_app_MEIN_IPHONE
    data:
      title: Es hat geklingelt
      message: Haustür
      data:
        url: /dashboard-mobil/mobil#klingel
        push:
          interruption-level: time-sensitive
```

## Entwickeln

```bash
npm test            # Logik-Tests
npm run build       # dist/ha-mobil-card.js
node test/preview.mjs   # Vorschaubilder in docs/ (Playwright)
```
