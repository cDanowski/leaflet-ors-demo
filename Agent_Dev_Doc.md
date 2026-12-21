# Agent_Dev_Doc – Entwicklungsdokumentation der Isochronen-Demo

Diese Datei dokumentiert jede Änderung an der Web-App. Neue Einträge werden am Ende
ergänzt, bestehende Einträge bleiben unverändert.

### 1 / Erstaufbau der Isochronen-Demo
- **Art der Erweiterung:** Neue Funktion
- **Inhaltlicher Umfang:**
  - `index.html`: Vollflächiger Leaflet-Kartencontainer (`#map`), schwebendes
    Bootstrap-Panel (`#control-panel`) oben rechts mit Profil-Dropdown
    (`#profile-select`: `foot-walking`, `cycling-regular`, `driving-car`),
    Submit-Button (`#calculate-button`) inkl. Spinner (`#button-spinner`,
    `#button-label`), Status-Anzeige (`#status-message`, `role="status"` +
    `aria-live="polite"`) und kompakte Farblegende (`#isochrone-legend`).
    Bootstrap 5.3.9 (CSS) und Leaflet 1.9.4 per CDN inkl. `integrity`-Attribut;
    eingebettetes SVG-Favicon (Data-URI). Keine Inline-Styles, keine Inline-Handler.
  - `app.css`: Vollflächenlayout (`html`/`body`/`.app-main`/`.map-container`),
    absolut positioniertes Panel (z-index 1001 über den Leaflet-Controls),
    responsive Anpassung per `min()` und Media-Query (max. 60 % Höhe auf Smartphones),
    CSS-Variablen für die drei Isochronen-Farben, Legenden-Swatches und Popup-Typografie.
  - `app.js`: Konstanten (ORS-Basis-URL, Campus-Koordinaten in Leaflet- und
    ORS-Schreibweise, `range: [300, 600, 900]`, Style-/Label-Tabelle),
    Aufbau von Karte, Marker + Popup und `L.featureGroup()` für die Isochronen,
    die 4-stufige Client-Server-Logik mit nummerierten `console.log()`-Ausgaben,
    Fehlerbehandlung (`try/catch`, `response.ok`, `AbortController`, ORS-Fehlermeldung
    auslesen) sowie Lade- und Statuslogik.
  - `Agent_Dev_Doc.md`: Diese Dokumentation (neu angelegt).
- **Herangehensweise:**
  - Klare Trennung der Verantwortlichkeiten: `initializeApplication()` baut Karte und
    Listener auf; `handleFormSubmit()` orchestriert nur; `requestIsochrones()` kapselt
    `fetch`; `renderIsochrones()` zeichnet. So bleibt jeder Schritt einzeln lesbar.
  - Zwei getrennte Koordinaten-Konstanten (`[Lat, Lng]` für Leaflet, `[Lng, Lat]` für
    ORS) machen den klassischen Koordinatentausch didaktisch sichtbar.
  - `range` wird aufsteigend gesendet (API-Vorgabe). Erst die Antwort wird in
    `sortFeaturesByDurationDescending()` absteigend sortiert (900 → 600 → 300), damit
    die große 15-Minuten-Zone zuerst gezeichnet wird und die kleine 5-Minuten-Zone
    oben liegt und anklickbar bleibt.
  - Vor jedem Zeichnen entfernt `isochroneLayerGroup.clearLayers()` alle alten Layer;
    danach folgt `fitMapToIsochrones()` mit `fitBounds()` und Innenabstand.
  - Popups werden je GeoJSON-Feature gebunden (`className: 'isochrone-popup'`) und
    zeigen Minutenangabe, Profil und Sekundenwert.
  - Bewusst schlanker Stack: Bootstrap nur als CSS (keine JS-Komponente verwendet),
    keine weiteren Bibliotheken; dadurch weniger CDN-Abhängigkeiten und ein leichter
    nachvollziehbarer Code für Studierende.
  - Aufruf über `file://` oder einen lokalen Webserver ist möglich; der ORS antwortet
    mit `Access-Control-Allow-Origin: *`, daher funktioniert `fetch` in beiden Fällen.
- **Ergebnis des funktionalen Tests:** Erfolgreich (25/25 Prüfungen bestanden).
  - Vorab geprüft: `GET https://ors.fbg-hsbo.de/v2/health` → `200 {"status":"ready"}`;
    CORS-Preflight erlaubt `POST` mit `content-type`; Muster-POST liefert
    `FeatureCollection` mit 3 Polygonen (`properties.value` = 300/600/900).
  - SRI-Hashes von Bootstrap 5.3.9 und Leaflet 1.9.4 gegen die offiziellen Werte und
    gegen die ausgelieferten Dateien nachgerechnet – identisch.
  - Statisch: `node --check app.js` ohne Fehler; alle `getElementById`-IDs aus `app.js`
    existieren in `index.html`; alle selbst definierten CSS-Klassen werden verwendet.
  - Funktional (lokaler Server `python -m http.server 5500`, Microsoft Edge headless
    über das DevTools-Protokoll): keine JavaScript-Ausnahmen, keine Konsolenfehler
    (404/Netzwerk); Karte initialisiert, Marker und Panel sichtbar; Klick auf den
    Button deaktiviert Button und Dropdown, zeigt Spinner und Ladetext; nach der
    Antwort 3 Polygone in den Farben `#ef4444`/`#eab308`/`#22c55e` in der Reihenfolge
    900 → 600 → 300, `fitBounds()` angewendet, Erfolgs-Alert sichtbar; Popup der
    5-Minuten-Zone zeigt „5 Minuten … 300 Sekunden Fahrzeit“; zweiter Lauf mit
    `driving-car` ersetzt die Layer (3 statt 6); simulierter HTTP-500-Fehler zeigt
    die Servermeldung als `alert-danger` und reaktiviert den Button; die Konsole
    protokolliert die Schritte 1) bis 4) inklusive URL und HTTP-Status.
