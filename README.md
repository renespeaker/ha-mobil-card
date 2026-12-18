# Mobil-Karte fürs iPhone

Eine Home-Assistant-Karte für unterwegs, gebaut fürs iPhone (iPhone 15, 16 und 17, 393 Punkte breit, hochkant). Sie zeigt nur, was man auf dem Handy wirklich braucht: Ist zu Hause alles ruhig, wer steht an der Tür, wie lange dauert die Fahrt, und ein paar Knöpfe für den schnellen Zugriff.

> **Stand: Entwurf.** Die Karte ist noch in Planung, es gibt noch keinen Code und keine Installation über HACS. Die Bilder zeigen den aktuellen Entwurf.

![Entwurf mit Beispieldaten, hell](docs/entwurf-hell.png)

![Entwurf mit Beispieldaten, dunkel](docs/entwurf-dunkel.png)

*Entwurf mit ausgedachten Beispieldaten; Kamerabilder sind Platzhalter.*

Gleiches Aussehen wie die Wall-Panel-Karten (`ha-start2-card`, `ha-weather-card`, `ha-cam-card` …): gleiche Kopfzeile, Farben, Schrift und Kartenecken, hell und dunkel.

## Geplanter Inhalt

- **Kopfzeile:** Statussatz („Alles ruhig“, „Terrassentür offen“), Datum und Uhrzeit, darunter Hinweise wie die nächste Müllabfuhr oder fertige Wäsche.
- **Haustür:** Livebild mit Öffnen, Licht und Nachtsicht; darunter die weiteren Kameras klein.
- **Schnell:** Rollläden auf und zu, alle Lichter aus, Außenlicht, Abwesend.
- **Türen und Bewegung:** alle Melder auf einen Blick.
- **Fahrzeit ab Home:** die wichtigsten Ziele mit Fahrzeit jetzt und Abweichung vom Üblichen.
- **Tanken:** Lieblingstankstelle und günstigste in der Nähe, mit der besten Uhrzeit.
- **Wetter:** Temperatur, Aussagesatz und Regen in den nächsten 60 Minuten.
- **Energie:** PV, Hausverbrauch, Speicher und Netz.
- **Klingel-Vollbild:** öffnet sich per Mitteilung; die Tür öffnet nur per Schieben, damit nichts aus Versehen in der Tasche passiert.

## Datenquellen

Die Karte soll nur Entitäten aus Home Assistant lesen, die es schon gibt, zum Beispiel von den Integrationen, die auch die Wall-Panel-Karten nutzen (Waze-Fahrzeit, Tankerkönig, Wetter, Kameras über WebRTC). Zugangsdaten und Stream-Adressen gehören wie bei `ha-cam-card` nicht in die Karte.
