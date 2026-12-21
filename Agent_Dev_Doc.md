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

### 2 / Profil-Auswahl als horizontale Icon-Button-Leiste (Font Awesome)
- **Art der Erweiterung:** Refaktorisierung (Austausch der UI-Komponente)
- **Inhaltlicher Umfang:**
  - `index.html`: Font Awesome Free **7.3.1** per CDN (jsdelivr, `integrity` SHA-384)
    ergänzt. Das `<select id="profile-select">` samt `<label for="profile-select">`
    und den Optionen wurde vollständig entfernt. Neu: `<span id="profile-label">`
    als Beschriftung und `div#profile-toolbar` als Bootstrap-`btn-toolbar` mit
    `gap-2` sowie drei `button.btn.btn-outline-secondary.profile-button.flex-fill`
    (`#profile-button-foot-walking`, `#profile-button-cycling-regular`,
    `#profile-button-driving-car`) mit `data-profile`, `aria-pressed`,
    Font-Awesome-Icon (`fa-person-walking`, `fa-bicycle`, `fa-car`) und
    `visually-hidden`-Text; `foot-walking` startet mit `profile-button--active`
    und `aria-pressed="true"`. Keine Inline-Styles, keine Inline-Handler.
  - `app.css`: `select`-Bezüge aus dem Kopfkommentar entfernt; neue Variablen
    `--profile-active-color: #e30613` und `--profile-active-color-darker: #b90510`;
    neue Regeln `.profile-button .fa-solid` (Icon-Größe) und
    `.profile-button--active` (Akzentfarbe inkl. Hover, Active, Disabled und
    rotem Fokusring).
  - `app.js`: neue Zustandsvariable `selectedProfile` mit Startwert aus
    `DEFAULT_PROFILE = 'foot-walking'`; `readDomReferences()` liest die Buttons per
    `querySelectorAll('.profile-button')` + `Array.from()`;
    `ensureDomReferencesAvailable()` erkennt auch eine leere Button-Liste als
    Fehler; neuer Listener `handleProfileButtonClick()` (setzt nur den aktiven
    Button, kein Request) und `selectProfile()`; `readSelectedProfile()` liest die
    Zustandsvariable statt des Dropdowns; `setLoadingState()` deaktiviert alle
    Profil-Buttons; `initializeApplication()` synchronisiert die Startauswahl;
    Kommentare und Konsolenausgaben aktualisiert (`1a) UI-Aktion …`).
  - `Agent_Dev_Doc.md`: dieser Eintrag.
- **Herangehensweise:**
  - Bewusst reine Bootstrap-Lösung: `btn-toolbar` (Flex-Container) liefert die
    horizontale Leiste, `gap-2` den Abstand zwischen den Schaltflächen und
    `flex-fill` die gleichmäßige Breite. Dadurch ist keine eigene Layout-Regel
    nötig; die Icon-only-Buttons sind Bootstrap-Standard.
  - Der aktive Zustand überschreibt in `app.css` **keine** Bootstrap-Regeln,
    sondern belegt nur die `--bs-btn-*`-Variablen des Buttons neu. Hover-, Fokus-
    und Disabled-Verhalten (z. B. während einer laufenden Anfrage) bleiben damit
    Original-Bootstrap, erscheinen aber in der Akzentfarbe `#e30613`.
  - Barrierefreiheit: `role="group"` + `aria-labelledby` gruppieren die Auswahl,
    `aria-pressed` meldet den aktiven Button, das Icon ist `aria-hidden` und der
    zugängliche Name steht im `visually-hidden`-Text (zusätzlich `title`).
  - Separation of Concerns: Auswahl (Klick → Zustand) ist von der Berechnung
    (Submit → 4-stufige Kommunikation) getrennt. Die Berechnungslogik blieb
    unverändert und liest das Profil weiterhin über `readSelectedProfile()`.
  - Der SRI-Hash der Font-Awesome-CSS-Datei wurde aus der ausgelieferten Datei
    berechnet und gegen zwei CDNs (jsdelivr/unpkg) gegengeprüft; Version 7.3.1
    existiert im npm-Registry und enthält alle drei verwendeten Icon-Klassen.
- **Ergebnis des funktionalen Tests:** Erfolgreich (24/24 Prüfungen bestanden).
  - Statisch: `node --check app.js` ohne Fehler; alle `getElementById`-IDs aus
    `app.js` existieren in `index.html`; `.profile-button` und
    `.profile-button--active` sind in Markup, CSS und JS konsistent; keine
    Restvorkommen von `profile-select`/`form-select` (nur erklärende Kommentare zum
    alten Markup); keine Inline-Styles/-Handler.
  - Funktional (lokaler Server, Microsoft Edge headless über das
    DevTools-Protokoll): drei Buttons in der `btn-toolbar`, gleich breit (95 px);
    `foot-walking` initial aktiv; Font Awesome 7 geladen, Icon-Codepoints
    `f554`/`f206`/`f1b9`; aktiver Button `rgb(227, 6, 19)` mit weißem Icon, Hover
    `rgb(185, 5, 16)`, inaktive Buttons transparent; Klick auf „Fahrrad“ ändert nur
    Zustand und `aria-pressed` **ohne** Netzwerk-Request; während der Anfrage sind
    alle Profil-Buttons deaktiviert und danach wieder bedienbar;
    `POST /v2/isochrones/foot-walking` liefert 3 Polygone in den Farben
    `#ef4444`/`#eab308`/`#22c55e` (Reihenfolge 15 → 10 → 5 Minuten); zweiter Lauf
    mit „Auto“ ersetzt die Layer (3 statt 6); die Konsole protokolliert die
    Schritte 1) bis 4) und zeigt keine Fehler (kein 404, keine SRI-/CORS-Fehler).

