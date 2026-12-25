# MapsApp

Navigation im Stil eines Racing-HUDs: Der Tacho legt sich als Ring um die Minimap, die Route leuchtet neonfarben, und am Ziel gibt es eine Auswertung. Läuft im Browser und lässt sich auf dem Homescreen installieren.

| Cockpit | Verfolger | Planung |
| --- | --- | --- |
| ![Cockpit mit Tacho-Ring und Minimap](docs/cockpit.png) | ![Verfolgeransicht in 3D](docs/chase.png) | ![Routenplanung mit Alternativen](docs/plan.png) |

<sub>Die Bilder zeigen die künstliche Stadt aus den automatischen Tests, nicht die echte Mapbox-Karte.</sub>

## Was die App kann

**Fahren**
- Abbiegehinweise mit Spurempfehlung, Kreisverkehren und „Danach“-Vorschau, dazu Sprachansagen auf Deutsch oder Englisch
- Tempolimit als Schild und auf dem Tacho, Warnung bei Überschreitung (Toleranz einstellbar)
- Automatische Neuberechnung beim Verlassen der Route oder bei falscher Fahrtrichtung
- Verkehrslage auf der Route, alle zwei Minuten aktualisiert
- Überbrückung von Tunneln: Ohne GPS wird die Position bis zu 90 Sekunden geschätzt
- Das Display bleibt während der Fahrt an

**Planen**
- Suche nach Adressen, Orten und Koordinaten, dazu Tanken, Laden, Parken, Essen und Kaffee in der Nähe oder entlang der Route
- Alternativrouten, bis zu 24 Stopps, Maut, Autobahn und Fähren vermeiden
- Zuhause, Arbeit, Favoriten und letzte Ziele
- Ziel per langem Druck auf die Karte setzen
- Teilbare Links: `…/MapsApp/?to=52.5208,13.4094&name=Fernsehturm`

**Extras**
- Drei Ansichten: Cockpit, Verfolger und Karte
- Windschutzscheiben-HUD: gespiegelte Anzeige für die Reflexion in der Scheibe
- Simulation: jede Route ohne Auto und ohne GPS abfahren
- Fahrtenbuch und Zielauswertung, die das Einhalten des Tempolimits belohnt
- Fünf Lackierungen, Kilometer oder Meilen
- Eine unterbrochene Fahrt lässt sich nach dem Neuladen fortsetzen

## Einrichten

Voraussetzung ist Node.js 22 oder 24.

```bash
npm install
cp .env.example .env.local   # Mapbox-Token eintragen
npm run dev
```

Einen kostenlosen öffentlichen Token (`pk.…`) gibt es unter [account.mapbox.com](https://account.mapbox.com/access-tokens/). Ohne Token fragt die App beim Start danach und speichert ihn nur im Browser.

> **Token schützen:** Ein öffentlicher Token steht für alle lesbar im ausgelieferten Code. Beschränke ihn bei Mapbox unter *URL restrictions* auf die eigene Adresse, damit niemand anders dein Kontingent verbraucht.

GPS funktioniert im Browser nur über `https://` oder auf `localhost`.

### Veröffentlichen

Jeder Push auf `master` wird geprüft, gebaut und auf GitHub Pages veröffentlicht. Der Token kommt aus dem Repository-Secret `VITE_MAPBOX_TOKEN`. Liegt die App unter einem anderen Pfad als `/MapsApp/`, muss `base` in `vite.config.js` angepasst werden.

## Verbrauch bei Mapbox

| Aktion | Anfragen |
| --- | --- |
| App öffnen | 1 Kartenaufruf |
| Tippen in der Suche | 1 Suche pro Tipp-Pause ab 3 Zeichen |
| Route planen oder ändern | 1 Routenanfrage |
| Fahren | höchstens 1 Routenanfrage pro 2 Minuten, dazu 1 pro Abweichung von der Route |

## Aufbau

```
src/
  nav/         Navigation ohne React und DOM
    engine.js      Zustandsautomat: planen → fahren → ankommen
    route.js       Mapbox-Antwort → flaches Routenmodell
    progress.js    Position auf die Route legen, nächstes Manöver
    simulator.js   virtuelles Auto
  map/         MapController: zeichnet Route, Auto und Kamera
  services/    alle Anfragen an Mapbox
  components/  Oberfläche
  hooks/       Verbindung von Navigation, Browser und React
  lib/         Geometrie, Formatierung, Übersetzungen, Ton
  sw.js        Offline-Start
e2e/           Browser-Tests
  mock/        nachgebaute Mapbox-API mit generierter Stadt
```

Die Navigation bekommt Positionen hinein und gibt Zustand heraus. Deshalb lassen sich Neuberechnung, Tunnel und Stopps ohne Browser und ohne Netz testen.

## Testen

```bash
npm run lint
npm test             # Navigation, Routenmodell, Mapbox-Anbindung
npm run test:e2e     # komplette Fahrten im Browser
```

Die Browser-Tests brauchen weder Token noch Netz. Beim ersten Mal ist `npx playwright install chromium` nötig.

## Datenschutz

Orte, Fahrten und Einstellungen bleiben auf dem Gerät. Karte, Suche und Routenberechnung laufen über Mapbox, das dafür Suchtexte und Positionen erhält.

## Hinweis

Die App ersetzt nicht den Blick auf die Straße. Es gelten immer die Schilder vor Ort. Bitte nur im Stand bedienen.
