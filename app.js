/*
 * app.js – Logik der Isochronen-Demo (Hochschule Bochum)
 *
 * Didaktisches Ziel
 * -----------------
 * Dieses Skript macht die vier Schritte der Client-Server-Kommunikation sichtbar.
 * Jeder Schritt wird mit einer nummerierten console.log()-Ausgabe protokolliert:
 *
 *   1) UI-Aktion             -> Profil-Button klicken (setzt nur den Zustand) bzw.
 *                               Formular abschicken (Profil aus dem Zustand lesen)
 *   2) Request bauen/senden  -> POST an https://ors.fbg-hsbo.de/v2/isochrones/{profil}
 *   3) Response empfangen    -> HTTP-Status prüfen und GeoJSON einlesen
 *   4) Verarbeiten/zeichnen  -> sortieren, alte Layer löschen, Polygone zeichnen
 *
 * Aufbau: Konstanten -> Zustand -> Initialisierung -> Funktionen je Schritt.
 * Jede Funktion hat genau eine Aufgabe (Single Responsibility) und beginnt mit
 * einem englischen Verb (initialize..., read..., build..., request..., render...).
 */

'use strict';

// ---------------------------------------------------------------------------
// Konstanten (Werte, die sich zur Laufzeit nicht ändern)
// ---------------------------------------------------------------------------

/** Basis-URL des selbst gehosteten OpenRouteService der Hochschule Bochum. */
const ORS_BASE_URL = 'https://ors.fbg-hsbo.de/v2';

/**
 * Standort der Hochschule Bochum in Leaflet-Schreibweise [Breitengrad, Längengrad].
 * Leaflet erwartet lat,lng – diese Reihenfolge ist NICHT identisch mit der ORS-API!
 */
const CAMPUS_COORDINATE_AS_LEAFLET_LAT_LNG = [51.4477, 7.2708];

/**
 * Derselbe Standort in ORS-Schreibweise [Längengrad, Breitengrad].
 * Die ORS-API (wie GeoJSON allgemein) erwartet lng,lat. Ein Vertauschen führt zu
 * Isochronen an einem völlig falschen Ort – deshalb sind beide Schreibweisen als
 * getrennte, selbsterklärende Konstanten hinterlegt.
 */
const CAMPUS_COORDINATE_AS_ORS_LNG_LAT = [7.2708, 51.4477];

/** Start-Zoomstufe der Karte (14 = Stadtteil-Ebene rund um den Campus). */
const INITIAL_MAP_ZOOM = 14;

/**
 * Angefragte Fahrzeiten in SEKUNDEN – aufsteigend, in der von der API erwarteten
 * Reihenfolge: 300 s = 5 Min, 600 s = 10 Min, 900 s = 15 Min.
 * Die Zeichenreihenfolge (15 -> 10 -> 5 Min) entsteht erst beim Sortieren der
 * Antwort in sortFeaturesByDurationDescending().
 */
const ISOCHRONE_RANGES_IN_SECONDS = [300, 600, 900];

/**
 * Zeitlimit für eine Anfrage. Ohne Limit würde die Oberfläche bei einem hängenden
 * Request dauerhaft im Ladezustand bleiben. Abgebrochen wird per AbortController.
 */
const REQUEST_TIMEOUT_IN_MILLISECONDS = 60000;

/**
 * Darstellungs-Definition je Fahrzeit (Sekunden -> Beschriftung + Farbe).
 * Die Farben sind identisch mit den CSS-Variablen in app.css. Doppelung ist hier
 * bewusst: Leaflet setzt die Füllfarbe als JavaScript-Wert am SVG-Pfad, kann also
 * die CSS-Klasse der Legende nicht übernehmen.
 */
const ISOCHRONE_STYLES_BY_SECONDS = {
  300: { label: '5 Minuten', color: '#22c55e' },
  600: { label: '10 Minuten', color: '#eab308' },
  900: { label: '15 Minuten', color: '#ef4444' }
};

/** Farbe für unerwartete Zeitwerte (Sicherheitsnetz, falls ORS andere Werte liefert). */
const FALLBACK_ISOCHRONE_COLOR = '#6b7280';

/** Lesbare Profilnamen für Statusmeldungen und Popups. */
const PROFILE_LABELS_BY_VALUE = {
  'foot-walking': 'Fußgänger',
  'cycling-regular': 'Fahrrad',
  'driving-car': 'Auto'
};

/**
 * Profil, das beim Laden der Seite aktiv ist (Fußgänger).
 * Der Wert entspricht dem in index.html initial markierten Button; so gibt es für
 * den Startzustand genau eine benannte Quelle statt eines "magic string" im Code.
 */
const DEFAULT_PROFILE = 'foot-walking';

/** Bootstrap-Alert-Klassen je Statusart (info = neutral, success/error farbig). */
const STATUS_ALERT_CLASSES_BY_TYPE = {
  info: 'alert-info',
  success: 'alert-success',
  error: 'alert-danger'
};

// ---------------------------------------------------------------------------
// Zustand (bewusst klein gehalten: DOM-Referenzen, Karte, Isochronen-Layer)
// ---------------------------------------------------------------------------

/** Objekt mit allen HTML-Elementen, die dieses Skript benötigt. */
let domReferences = null;

/**
 * Aktuell gewähltes ORS-Profil: 'foot-walking', 'cycling-regular' oder 'driving-car'.
 *
 * Diese Zustandsvariable ersetzt das frühere <select>-Dropdown. Der Klick auf einen
 * Profil-Button schreibt den Profilnamen hier hinein; die Berechnung liest ihn
 * später über readSelectedProfile() wieder aus. Vorteil: Die Oberfläche ist nur
 * noch eine Darstellung des Zustands, die Logik hängt nicht am DOM-Element.
 */
let selectedProfile = DEFAULT_PROFILE;

/** Die Leaflet-Karte (Instanz von L.Map). */
let mapInstance = null;

/** L.featureGroup() für alle Isochronen – so lassen sich alle Layer auf einmal löschen. */
let isochroneLayerGroup = null;

// ---------------------------------------------------------------------------
// Initialisierung
// ---------------------------------------------------------------------------

/**
 * Einstiegspunkt: wird ausgeführt, sobald das HTML vollständig geparst ist.
 * Reihenfolge: DOM-Referenzen lesen -> Karte aufbauen -> Layer-Gruppe anlegen ->
 * Event-Listener registrieren. Ohne DOM-Referenzen wird abgebrochen, damit ein
 * Tippfehler in einer id sofort als klarer Konsolenfehler sichtbar wird.
 */
function initializeApplication() {
  domReferences = readDomReferences();

  if (!ensureDomReferencesAvailable(domReferences)) {
    return;
  }

  mapInstance = initializeMap(domReferences.mapContainer);
  isochroneLayerGroup = createIsochroneLayerGroup(mapInstance);
  registerEventListeners();

  // Startauswahl mit dem Markup synchronisieren: index.html markiert bereits
  // foot-walking als aktiv. Der Aufruf sorgt dafür, dass Zustandsvariable und
  // Button-Markierung auch dann zusammenpassen, wenn das Markup einmal geändert wird.
  selectProfile(DEFAULT_PROFILE);

  console.log('Isochronen-Demo gestartet. Der Ablauf 1) bis 4) wird bei jeder Berechnung protokolliert.');
}

/**
 * Liest alle benötigten HTML-Elemente einmalig ein. Das ist performanter und
 * lesbarer, als die gleichen Selektoren in vielen Funktionen zu wiederholen.
 */
function readDomReferences() {
  return {
    mapContainer: document.getElementById('map'),
    isochroneForm: document.getElementById('isochrone-form'),
    // Array.from() wandelt die NodeList in ein echtes Array um. Dadurch stehen
    // später eindeutig alle Array-Methoden zur Verfügung (z. B. forEach()).
    profileButtons: Array.from(document.querySelectorAll('.profile-button')),
    calculateButton: document.getElementById('calculate-button'),
    buttonSpinner: document.getElementById('button-spinner'),
    buttonLabel: document.getElementById('button-label'),
    statusMessage: document.getElementById('status-message')
  };
}

/**
 * Prüft, ob alle DOM-Referenzen gefunden wurden. Fehlt eine id in index.html,
 * würde sonst später ein schwer lesbarer "Cannot read properties of null"-Fehler
 * auftreten. Deshalb: früh prüfen und verständlich melden.
 * Bei den Profil-Buttons ist nicht ein einzelnes Element, sondern die leere Liste
 * der Fehlerfall (kein Button mit der Klasse profile-button gefunden).
 */
function ensureDomReferencesAvailable(references) {
  const missingElementNames = Object.entries(references)
    .filter(([, element]) => !element || (Array.isArray(element) && element.length === 0))
    .map(([referenceName]) => referenceName);

  if (missingElementNames.length > 0) {
    console.error('Folgende HTML-Elemente fehlen (bitte die ids in index.html prüfen):', missingElementNames.join(', '));
    return false;
  }

  return true;
}

/**
 * Baut die Leaflet-Karte auf: OpenStreetMap-Basemap plus Marker am Campus.
 * @param {HTMLElement} mapContainer Element mit expliziter Höhe aus app.css.
 * @returns {L.Map} Die erzeugte Karteninstanz.
 */
function initializeMap(mapContainer) {
  const map = L.map(mapContainer, {
    center: CAMPUS_COORDINATE_AS_LEAFLET_LAT_LNG,
    zoom: INITIAL_MAP_ZOOM
  });

  // OpenStreetMap als Kachel-Basemap. Die attribution ist laut OSM-Nutzungs-
  // bedingungen Pflicht und wird von Leaflet unten rechts eingeblendet.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende'
  }).addTo(map);

  addCampusMarker(map);

  return map;
}

/**
 * Setzt den Marker inklusive Popup an die Hochschule Bochum.
 * bindPopup() hängt das Popup an den Marker; es öffnet sich beim Klick darauf.
 */
function addCampusMarker(map) {
  L.marker(CAMPUS_COORDINATE_AS_LEAFLET_LAT_LNG)
    .addTo(map)
    .bindPopup('<strong>Hochschule Bochum</strong><br>Startpunkt der Isochronen');
}

/**
 * Legt die Layer-Gruppe für alle Isochronen an. L.featureGroup() ist hier die
 * zentrale Idee: Alle Polygone landen in EINER Gruppe, sodass clearLayers() beim
 * nächsten Lauf mit einer Zeile alle alten Isochronen entfernt.
 */
function createIsochroneLayerGroup(map) {
  return L.featureGroup().addTo(map);
}

/**
 * Registriert die UI-Interaktionen. Es gibt zwei Einstiegspunkte:
 *  - Klick auf eine Profil-Schaltfläche: ändert nur den State (kein Request).
 *  - Submit-Event des Formulars: startet die 4-stufige Client-Server-Kommunikation.
 * So ist die UI-Aktion aus Schritt 1 eindeutig nachvollziehbar.
 */
function registerEventListeners() {
  domReferences.isochroneForm.addEventListener('submit', handleFormSubmit);

  // Jeder Profil-Button bekommt denselben Listener; welches Profil gemeint ist,
  // steht im data-profile-Attribut des jeweils geklickten Buttons.
  domReferences.profileButtons.forEach((profileButton) => {
    profileButton.addEventListener('click', handleProfileButtonClick);
  });
}

// Der Browser ruft den Listener erst nach dem vollständigen Parsen des HTML auf.
document.addEventListener('DOMContentLoaded', initializeApplication);

// ---------------------------------------------------------------------------
// Schritt 1: UI-Aktion
// ---------------------------------------------------------------------------

/**
 * Reagiert auf das Absenden des Formulars und steuert den gesamten Ablauf.
 * @param {SubmitEvent} event Wird benötigt, um den Standard-Reload zu verhindern.
 */
async function handleFormSubmit(event) {
  event.preventDefault();

  const profile = readSelectedProfile();

  console.log('1) UI-Aktion: Formular abgeschickt, gewähltes Profil = "%s".', profile);

  setLoadingState(true);
  showStatusMessage('info', `Isochronen für „${readProfileLabel(profile)}“ werden berechnet …`);

  try {
    // Schritt 2 und 3 stecken in requestIsochrones(): Request senden, Antwort prüfen.
    const isochroneGeoJson = await requestIsochrones(profile);

    // Schritt 4: Antwort sortieren und in Leaflet zeichnen.
    renderIsochrones(isochroneGeoJson, profile);

    const isochroneCount = isochroneLayerGroup.getLayers().length;
    showStatusMessage(
      'success',
      `Isochronen erfolgreich geladen: ${isochroneCount} Zonen für „${readProfileLabel(profile)}“.`
    );
  } catch (error) {
    // Jeder Fehler (HTTP-Fehler, Netzwerk, Zeitüberschreitung, leeres Ergebnis)
    // landet hier und wird verständlich in der Status-Anzeige ausgegeben.
    console.error('Fehler bei der Isochronen-Berechnung:', error);
    showStatusMessage('error', `Fehler bei der Isochronen-Berechnung: ${error.message}`);
  } finally {
    // Egal ob Erfolg oder Fehler: Button und Spinner wieder zurücksetzen.
    setLoadingState(false);
  }
}

/**
 * Reagiert auf einen Klick auf eine Profil-Schaltfläche (Teil der UI-Aktion).
 * Wichtig: Hier wird AUSSCHLIESSLICH der aktive Button gewechselt – es wird noch
 * kein Request gesendet. Erst der Button „Isochronen berechnen“ startet die
 * 4-stufige Client-Server-Kommunikation. Diese Trennung macht im Unterricht
 * sichtbar, dass eine Auswahl (UI-Zustand) noch keinen API-Aufruf bedeutet.
 */
function handleProfileButtonClick(event) {
  const clickedProfile = event.currentTarget.dataset.profile;

  // Defensiv: Fehlt das data-profile-Attribut oder ist das Profil bereits aktiv,
  // gibt es nichts zu ändern.
  if (!clickedProfile || clickedProfile === selectedProfile) {
    return;
  }

  selectProfile(clickedProfile);
  console.log(
    '1a) UI-Aktion: Profil-Button geklickt, neues Profil = "%s" (noch keine Berechnung).',
    clickedProfile
  );
}

/**
 * Setzt die Zustandsvariable und markiert genau den zugehörigen Button als aktiv.
 * Die Klasse profile-button--active liefert die Akzentfarbe aus app.css.
 * aria-pressed übermittelt den Zustand an Screenreader, weil reine Icon-Buttons
 * sonst nicht erkennen lassen, welche Auswahl gerade gilt.
 */
function selectProfile(profile) {
  selectedProfile = profile;

  domReferences.profileButtons.forEach((profileButton) => {
    const isActiveProfile = profileButton.dataset.profile === profile;

    profileButton.classList.toggle('profile-button--active', isActiveProfile);
    profileButton.setAttribute('aria-pressed', String(isActiveProfile));
  });
}

/** Liest den aktuell gewählten ORS-Profilnamen aus der Zustandsvariable. */
function readSelectedProfile() {
  return selectedProfile;
}

/** Übersetzt einen ORS-Profilnamen in einen lesbaren deutschen Namen. */
function readProfileLabel(profile) {
  return PROFILE_LABELS_BY_VALUE[profile] ?? profile;
}

// ---------------------------------------------------------------------------
// Schritt 2: Request bauen und senden
// ---------------------------------------------------------------------------

/**
 * Baut die vollständige Request-URL: {Basis-URL}/isochrones/{profil}.
 * encodeURIComponent() schützt vor Sonderzeichen im Profilnamen (hier zwar nicht
 * nötig, aber sauber – der Wert stammt aus dem data-profile-Attribut der Buttons).
 */
function buildIsochroneRequestUrl(profile) {
  return `${ORS_BASE_URL}/isochrones/${encodeURIComponent(profile)}`;
}

/**
 * Baut den JSON-Body für den POST-Request.
 * Wichtig: locations erwartet [Lng, Lat] – siehe CAMPUS_COORDINATE_AS_ORS_LNG_LAT.
 * range_type "time" bedeutet: range enthält Sekunden, nicht Meter.
 */
function buildIsochroneRequestBody() {
  return {
    locations: [CAMPUS_COORDINATE_AS_ORS_LNG_LAT],
    range: ISOCHRONE_RANGES_IN_SECONDS,
    range_type: 'time'
  };
}

/**
 * Schritt 2 + 3: sendet den POST-Request und liest die GeoJSON-Antwort.
 * async/await macht die asynchrone Kommunikation lesbar: Der Code "wartet" an
 * jeder await-Stelle, ohne den Browser zu blockieren.
 * @param {string} profile ORS-Profilname, z. B. "foot-walking".
 * @returns {Promise<object>} GeoJSON-FeatureCollection des OpenRouteService.
 */
async function requestIsochrones(profile) {
  const requestUrl = buildIsochroneRequestUrl(profile);
  const requestPayload = JSON.stringify(buildIsochroneRequestBody());

  console.log('2) Request bauen & senden: POST %s', requestUrl);
  console.log('   Request-Body:', requestPayload);
  console.log('   Hinweis: Die ORS-API erwartet [Lng, Lat] – Leaflet zeigt dagegen [Lat, Lng].');

  // AbortController erlaubt es, eine zu lange laufende Anfrage abzubrechen.
  const abortController = new AbortController();
  const timeoutIdentifier = setTimeout(
    () => abortController.abort(),
    REQUEST_TIMEOUT_IN_MILLISECONDS
  );

  try {
    const response = await fetch(requestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, application/geo+json'
      },
      body: requestPayload,
      signal: abortController.signal
    });

    // Bei HTTP/2 ist statusText leer – für eine gut lesbare Konsolenausgabe
    // wird dieser Sonderfall hier kurz erklärt statt "()" zu protokollieren.
    const readableStatusText = response.statusText === '' ? 'kein Statustext (HTTP/2)' : response.statusText;
    console.log('3) Response empfangen: HTTP-Status %d (%s) für Profil "%s".', response.status, readableStatusText, profile);

    // fetch() wirft bei HTTP-Fehlern (404, 500, ...) KEINEN Fehler. Deshalb muss
    // response.ok (Status 200-299) immer selbst geprüft werden.
    if (!response.ok) {
      const errorMessage = await readErrorMessageFromResponse(response);
      throw new Error(`Der OpenRouteService antwortete mit HTTP ${response.status}: ${errorMessage}`);
    }

    return await response.json();
  } catch (error) {
    // Fehler werden hier in verständliche deutsche Meldungen übersetzt.
    if (error.name === 'AbortError') {
      throw new Error('Die Anfrage hat das Zeitlimit überschritten und wurde abgebrochen.');
    }

    if (error instanceof TypeError) {
      throw new Error('Netzwerkfehler: Der OpenRouteService ist nicht erreichbar (Internetverbindung oder CORS-Einstellung prüfen).');
    }

    throw error;
  } finally {
    // Der Timer muss in jedem Fall gestoppt werden, sonst würde er später
    // unnötig einen Abbruch auslösen.
    clearTimeout(timeoutIdentifier);
  }
}

/**
 * Liest eine lesbare Fehlermeldung aus einer nicht-OK-Antwort.
 * ORS liefert im Fehlerfall JSON wie { "error": { "message": "..." } }; falls das
 * nicht gelingt, wird der Rohtext (gekürzt) zurückgegeben.
 */
async function readErrorMessageFromResponse(response) {
  try {
    const responseText = await response.text();

    if (responseText === '') {
      return 'Der Server hat keine Fehlermeldung geliefert.';
    }

    try {
      const errorPayload = JSON.parse(responseText);
      const parsedMessage = errorPayload?.error?.message ?? errorPayload?.error ?? errorPayload?.message;

      if (typeof parsedMessage === 'string' && parsedMessage.trim() !== '') {
        return parsedMessage;
      }
    } catch (parseError) {
      console.warn('Die Fehlerantwort war kein JSON – es wird der Rohtext angezeigt.', parseError);
    }

    return responseText.slice(0, 300);
  } catch (readError) {
    return `Die Fehlerantwort konnte nicht gelesen werden (${readError.message}).`;
  }
}

// ---------------------------------------------------------------------------
// Schritt 4: Response verarbeiten und in Leaflet zeichnen
// ---------------------------------------------------------------------------

/**
 * Prüft die GeoJSON-Struktur und liefert die Feature-Liste.
 * Bewusst defensiv: Ein unerwartetes Format soll eine klare Meldung erzeugen,
 * statt später beim Zeichnen mit einem TypeError abzubrechen.
 */
function extractIsochroneFeatures(isochroneGeoJson) {
  if (!isochroneGeoJson || isochroneGeoJson.type !== 'FeatureCollection' || !Array.isArray(isochroneGeoJson.features)) {
    throw new Error('Unerwartetes Antwortformat: Es wurde eine GeoJSON-FeatureCollection erwartet.');
  }

  if (isochroneGeoJson.features.length === 0) {
    throw new Error('Der OpenRouteService hat keine Isochronen zurückgegeben.');
  }

  return isochroneGeoJson.features;
}

/**
 * Liest die Fahrzeit (in Sekunden) aus properties.value eines Features.
 * ORS liefert hier z. B. 300, 600 oder 900. Number() fängt den Fall ab, dass
 * der Wert als String ankommt; ungültige Werte werden als 0 behandelt.
 */
function readFeatureDurationInSeconds(feature) {
  const durationValue = Number(feature?.properties?.value);
  return Number.isFinite(durationValue) ? durationValue : 0;
}

/**
 * Sortiert die Features ABSTEIGEND nach Fahrzeit: 900 s (15 Min) -> 600 s (10 Min)
 * -> 300 s (5 Min).
 *
 * Warum ist das wichtig? Leaflet zeichnet später hinzugefügte Layer oben drauf.
 * Die 15-Minuten-Zone ist die größte Fläche und würde sonst die kleinen Zonen
 * überdecken – dann wäre die 5-Minuten-Zone nicht mehr anklickbar.
 * sort() verändert das Original-Array; deshalb wird vorher mit [...] kopiert.
 */
function sortFeaturesByDurationDescending(features) {
  return [...features].sort(
    (firstFeature, secondFeature) =>
      readFeatureDurationInSeconds(secondFeature) - readFeatureDurationInSeconds(firstFeature)
  );
}

/**
 * Übersetzt eine Fahrzeit in Sekunden in die Beschriftung aus der Style-Tabelle.
 * Fallback (z. B. bei 450 s): auf Minuten gerundeter Text.
 */
function readDurationLabelInMinutes(durationInSeconds) {
  const styleDefinition = ISOCHRONE_STYLES_BY_SECONDS[durationInSeconds];

  if (styleDefinition) {
    return styleDefinition.label;
  }

  return `${Math.round(durationInSeconds / 60)} Minuten`;
}

/**
 * Erzeugt die Leaflet-Style-Optionen für ein Polygon.
 * Die Füllfarbe entspricht der Legende; halbtransparent, damit die OSM-Karte
 * darunter sichtbar bleibt und sich die Zonen überlagern können.
 */
function createIsochroneStyle(durationInSeconds) {
  const styleDefinition = ISOCHRONE_STYLES_BY_SECONDS[durationInSeconds];
  const isochroneColor = styleDefinition?.color ?? FALLBACK_ISOCHRONE_COLOR;

  return {
    color: isochroneColor,
    weight: 2,
    opacity: 0.9,
    fillColor: isochroneColor,
    fillOpacity: 0.28
  };
}

/**
 * Baut den Popup-Inhalt für eine Isochrone: Minutenangabe als Kerninformation,
 * dazu Profil und Sekundenwert als Zusatz. Die Werte stammen ausschließlich aus
 * festen Tabellen bzw. Zahlen – es wird keine Nutzereingabe als HTML eingesetzt.
 */
function createIsochronePopupContent(durationInSeconds, profile) {
  const durationLabel = readDurationLabelInMinutes(durationInSeconds);

  return [
    `<strong>${durationLabel}</strong>`,
    `Profil: ${readProfileLabel(profile)}`,
    `<span class="isochrone-popup-hint">${durationInSeconds} Sekunden Fahrzeit</span>`
  ].join('<br>');
}

/**
 * Schritt 4 im engeren Sinn: alte Isochronen entfernen, neue sortiert zeichnen
 * und anschließend den Kartenausschnitt an das Ergebnis anpassen.
 * @param {object} isochroneGeoJson GeoJSON-FeatureCollection aus der Antwort.
 * @param {string} profile ORS-Profilname für den Popup-Text.
 */
function renderIsochrones(isochroneGeoJson, profile) {
  const sortedFeatures = sortFeaturesByDurationDescending(extractIsochroneFeatures(isochroneGeoJson));

  console.log(
    '4) Verarbeiten & zeichnen: %d Isochronen, sortiert nach Fahrzeit absteigend (%s).',
    sortedFeatures.length,
    sortedFeatures.map((feature) => readDurationLabelInMinutes(readFeatureDurationInSeconds(feature))).join(' -> ')
  );

  // Pflicht laut Projektregeln: alte Layer vollständig entfernen, bevor neu gezeichnet wird.
  // Ohne clearLayers() würden sich die Zonen mehrerer Berechnungen überlagern.
  isochroneLayerGroup.clearLayers();

  sortedFeatures.forEach((feature) => {
    const durationInSeconds = readFeatureDurationInSeconds(feature);

    // L.geoJSON() wandelt das GeoJSON-Feature direkt in einen Leaflet-Layer um.
    // bindPopup() erhält einen eigenen Popup-Klassennamen für die Typografie in app.css.
    const isochroneLayer = L.geoJSON(feature, { style: createIsochroneStyle(durationInSeconds) });
    isochroneLayer.bindPopup(createIsochronePopupContent(durationInSeconds, profile), {
      className: 'isochrone-popup'
    });

    isochroneLayer.addTo(isochroneLayerGroup);
    // Durch die Sortierung wird die 15-Minuten-Zone zuerst gezeichnet und liegt
    // damit unten; die 5-Minuten-Zone kommt zuletzt und bleibt anklickbar.
  });

  fitMapToIsochrones();
}

/**
 * Passt den Kartenausschnitt an die gemeinsame Bounding-Box aller Isochronen an.
 * getBounds() der FeatureGroup liefert die Hülle um alle enthaltenen Layer.
 */
function fitMapToIsochrones() {
  if (isochroneLayerGroup.getLayers().length === 0) {
    return;
  }

  mapInstance.fitBounds(isochroneLayerGroup.getBounds(), { padding: [24, 24] });
  console.log('   fitBounds() auf die gemeinsame Bounding-Box der Isochronen angewendet.');
}

// ---------------------------------------------------------------------------
// UI-Hilfsfunktionen (Ladezustand und Statusmeldung)
// ---------------------------------------------------------------------------

/**
 * Schaltet den Ladezustand der Oberfläche um.
 * Während einer Anfrage werden Button UND alle Profil-Schaltflächen deaktiviert:
 * Ein zweiter Klick wäre sonst möglich, und ein Profilwechsel mitten im Request
 * würde die angezeigte Statusmeldung verfälschen.
 */
function setLoadingState(isLoading) {
  domReferences.calculateButton.disabled = isLoading;
  domReferences.profileButtons.forEach((profileButton) => {
    profileButton.disabled = isLoading;
  });
  domReferences.buttonSpinner.classList.toggle('d-none', !isLoading);
  domReferences.buttonLabel.textContent = isLoading ? 'Berechnung läuft …' : 'Isochronen berechnen';
  domReferences.isochroneForm.setAttribute('aria-busy', String(isLoading));
}

/**
 * Zeigt eine Statusmeldung als Bootstrap-Alert an.
 * @param {'info'|'success'|'error'} statusType Art der Meldung (steuert die Farbe).
 * @param {string} messageText Anzuzeigender Text.
 */
function showStatusMessage(statusType, messageText) {
  const alertClass = STATUS_ALERT_CLASSES_BY_TYPE[statusType] ?? 'alert-secondary';

  // Alle möglichen Alert-Klassen entfernen, damit ein Wechsel von Fehler zu
  // Erfolg nicht beide Farben gleichzeitig anzeigt.
  domReferences.statusMessage.classList.remove(
    'd-none',
    'alert-info',
    'alert-success',
    'alert-danger',
    'alert-secondary'
  );
  domReferences.statusMessage.classList.add(alertClass);
  domReferences.statusMessage.textContent = messageText;
}

