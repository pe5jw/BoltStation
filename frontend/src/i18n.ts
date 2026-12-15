// Taal en kleurthema (Instellingen → Weergave). Beide staan in localStorage en
// gelden voor alle vensters: een wijziging in het ene venster zet de andere
// vensters mee (storage-event).
//
// Vertalen: zet tekst in T("Nederlandse tekst"). Staat de Engelse vertaling in
// EN, dan verschijnt die bij taal "en"; anders blijft het Nederlands staan.

import enFile from "./locales/en.json";
import deFile from "./locales/de.json";

export type Lang = "nl" | "en" | "de";
export type Theme = "dark" | "night" | "blue" | "light" | "contrast";

const LANG_KEY = "boltstation.lang";
const THEME_KEY = "boltstation.theme";

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

const asLang = (v: string | null): Lang => (v === "en" || v === "de" ? v : "nl");
export const lang: Lang = asLang(read(LANG_KEY));

export function getTheme(): Theme {
  const t = read(THEME_KEY);
  return t === "night" || t === "blue" || t === "light" || t === "contrast" ? t : "dark";
}

export function applyTheme(t: Theme = getTheme()) {
  if (t === "dark") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
}

export function setTheme(t: Theme) {
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    /* niet erg */
  }
  applyTheme(t);
}

/** Taal wisselen: alle vensters laden opnieuw (via het storage-event). */
export function setLang(l: Lang) {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    /* niet erg */
  }
  location.reload();
}

/** Andere vensters volgen een wijziging van taal of thema. */
export function installAppearanceSync() {
  applyTheme();
  document.documentElement.lang = lang;
  // meldingen uit de desktop-app zelf (fouten, tray-menu) in dezelfde taal
  if ("__TAURI_INTERNALS__" in window)
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("set_ui_lang", { lang })).catch(() => {});
  window.addEventListener("storage", (e) => {
    if (e.key === THEME_KEY) applyTheme();
    if (e.key === LANG_KEY && asLang(e.newValue) !== lang) location.reload();
  });
}

/** Vertaal een Nederlandse tekst. `{0}`, `{1}` … worden vervangen door `args`. */
export function T(nl: string, ...args: (string | number | null | undefined)[]): string {
  // Duits: waar nog geen Duitse vertaling is, Engels (beter te volgen dan Nederlands)
  const s = lang === "de" ? (DE[nl] ?? EN[nl] ?? nl) : lang === "en" ? (EN[nl] ?? nl) : nl;
  return args.length ? s.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? "")) : s;
}

const EN: Record<string, string> = {
  ...(enFile as Record<string, string>),
  // vensters en menu
  "Geheugen": "Memory",
  "Instellingen": "Settings",
  "Koppelingen": "Links",
  "Over": "About",
  "Weergave": "Appearance",
  // verbinding
  "verbonden": "connected",
  "Verbreek": "Disconnect",
  "Zoek HL2": "Find HL2",
  "IP-adres HL2": "HL2 IP address",
  "Vraag de HL2 direct op dit IP, ook in een ander subnet": "Ask the HL2 directly at this IP, also in another subnet",
  "Lager = minder data; 48 kHz is aan te raden via VPN/Tailscale": "Lower = less data; 48 kHz is recommended over VPN/Tailscale",
  "Verbind": "Connect",
  "Overnemen": "Take over",
  "Stopt het andere programma dat de radio vasthoudt": "Stops the other program that holds the radio",
  "Klik: digimode kiezen": "Click: choose digital mode",
  "RADE: digitale spraak van FreeDV": "RADE: FreeDV digital voice",
  "MHz of kHz": "MHz or kHz",
  "Volume. Muiswiel = 1 dB, Shift = 10 dB, dubbelklik = 0 dB. Boven +30 dB kunnen sterke signalen vervormen.":
    "Volume. Mouse wheel = 1 dB, Shift = 10 dB, double-click = 0 dB. Above +30 dB strong signals may distort.",
  "Leveler: maakt zacht geluid tot +24 dB luider en houdt sterke signalen binnen de perken (limiter)":
    "Leveler: raises quiet audio by up to +24 dB and keeps strong signals in check (limiter)",
  "Zendfilter: de audio-bandbreedte van je eigen signaal. Het ontvangstfilter kies je met de knoppen naast de modes.":
    "TX filter: the audio bandwidth of your own signal. Choose the RX filter with the buttons next to the modes.",
  "Microfoon van deze browser gebruiken om te zenden": "Use this browser's microphone to transmit",
  "Microfoonniveau (piek)": "Microphone level (peak)",
  "Vasthouden om te zenden (of de spatiebalk)": "Hold to transmit (or the space bar)",
  "Buffer in de browser: groeit bij haperingen, krimpt weer als het rustig is": "Browser buffer: grows on dropouts, shrinks again when stable",
  // DSP-voorbereiding
  "DSP wordt voorbereid": "Preparing DSP",
  "— eenmalig na de eerste start of een update; de radio is daarna direct te gebruiken.": "— once after the first start or an update; the radio is ready right after.",
  "ongeveer {0}%": "about {0}%",
  "nog ca. {0}": "about {0} left",
  "DSP-voorbereiding (FFTW) mislukt: {0}": "DSP preparation (FFTW) failed: {0}",
  // sluiten
  "BoltStation sluiten": "Close BoltStation",
  "In de tray lopen de engine en de webtoegang door; je opent BoltStation weer via het tray-icoon.":
    "In the tray the engine and web access keep running; reopen BoltStation from the tray icon.",
  "Naar de tray": "To the tray",
  "Afsluiten": "Quit",
  "Annuleren": "Cancel",
  "Keuze onthouden (aan te passen in Instellingen → Web)": "Remember my choice (change it in Settings → Web)",
  // weergave
  "Taal": "Language",
  "Kleurthema": "Colour theme",
  "Donker (standaard)": "Dark (default)",
  "Nacht (rood, gedimd)": "Night (red, dimmed)",
  "Blauw": "Blue",
  "Licht": "Light",
  "Hoog contrast": "High contrast",
  "De taal geldt voor alle vensters; die laden daarvoor even opnieuw. Nog niet alle vensters zijn vertaald: wat nog niet vertaald is, blijft Nederlands.":
    "The language applies to all windows, which reload briefly. Not every window is translated yet: anything not yet translated stays in Dutch.",
  "Het thema geldt meteen voor alle vensters. Nacht is rood en gedimd, zodat je ogen in het donker gewend blijven.":
    "The theme applies to all windows at once. Night is red and dimmed so your eyes stay adapted to the dark.",
  "Toegangscode": "Access code",
  "Hoofdscherm": "Main screen",
  "Compact": "Compact",
  "Uitgebreid": "Full",
  "Compact: band, mode, filter, AGC en stap als één regel die je openklapt (met vastzetten), één meter en de spectrum-instellingen onder het tandwiel. Uitgebreid: alle knoppen zichtbaar, zoals vroeger.":
    "Compact: band, mode, filter, AGC and step as one row that opens on click (can be pinned), a single meter and the spectrum settings under the gear. Full: all buttons visible, as before.",
  "stap": "step",
  "Vastgezet; klik om los te maken": "Pinned; click to unpin",
  "Klik om te kiezen": "Click to choose",
  "Losmaken": "Unpin",
  "Vastzetten: blijft open": "Pin: stays open",
  "losmaken": "unpin",
  "vastzetten": "pin",
  "ADC- en AGC-balken tonen": "Show ADC and AGC bars",
  "Alleen de S-meter tonen": "Show only the S-meter",
  "Zendinstellingen die je zelden verandert": "Transmit settings you rarely change",
  "verder": "continue",
  "met BoltStation-patches": "with BoltStation patches",
  "BoltStation wordt gemaakt met veel liefde voor de radio, en nog meer koffie. Een flink deel van de code is geschreven met een dampende mok naast het toetsenbord en een S9+ signaal in de koptelefoon.":
    "BoltStation is made with a lot of love for radio, and even more coffee. A good part of the code was written with a steaming mug next to the keyboard and an S9+ signal in the headphones.",
  "Heb je plezier van BoltStation en wil je de koffiepot vol houden? Trakteer me dan op een kopje via Ko-fi. Elke kop wordt dankbaar opgedronken, en meestal komt er een nieuwe functie uit.":
    "Enjoying BoltStation and want to keep the coffee pot full? Treat me to a cup on Ko-fi. Every cup is gratefully drunk, and usually a new feature comes out of it.",
  "Geen koffie? Ook goed: een QSO, een bugmelding of een idee op GitHub is net zo welkom. 73, Joeri (PE5JW)":
    "No coffee? That's fine too: a QSO, a bug report or an idea on GitHub is just as welcome. 73, Joeri (PE5JW)",
  "BoltStation · MIT-licentie · de engine valt onder de GPL (zie NOTICE.md en de releasepagina voor de broncode).":
    "BoltStation · MIT licence · the engine is under the GPL (see NOTICE.md and the release page for the source code).",
};

// ---- schermindeling van het TRX-venster: compact (standaard) of uitgebreid ----
export type TrxLayout = "compact" | "full";
const LAYOUT_KEY = "boltstation.trxLayout";
export function getTrxLayout(): TrxLayout {
  return read(LAYOUT_KEY) === "full" ? "full" : "compact";
}
const layoutListeners = new Set<(l: TrxLayout) => void>();
export function onTrxLayout(f: (l: TrxLayout) => void) {
  layoutListeners.add(f);
  return () => void layoutListeners.delete(f);
}
export function setTrxLayout(l: TrxLayout) {
  try {
    localStorage.setItem(LAYOUT_KEY, l);
  } catch {
    /* niet erg */
  }
  layoutListeners.forEach((f) => f(l));
}
window.addEventListener("storage", (e) => {
  if (e.key === LAYOUT_KEY) layoutListeners.forEach((f) => f(getTrxLayout()));
});

const DE: Record<string, string> = {
  ...(deFile as Record<string, string>),
  // Fenster und Menü
  "Geheugen": "Speicher",
  "Instellingen": "Einstellungen",
  "Koppelingen": "Verbindungen",
  "Over": "Über",
  "Weergave": "Darstellung",
  // Verbindung
  "verbonden": "verbunden",
  "Verbreek": "Trennen",
  "Zoek HL2": "HL2 suchen",
  "IP-adres HL2": "IP-Adresse HL2",
  "Vraag de HL2 direct op dit IP, ook in een ander subnet": "Den HL2 direkt unter dieser IP abfragen, auch in einem anderen Subnetz",
  "Lager = minder data; 48 kHz is aan te raden via VPN/Tailscale": "Niedriger = weniger Daten; 48 kHz empfohlen über VPN/Tailscale",
  "Verbind": "Verbinden",
  "Overnemen": "Übernehmen",
  "Stopt het andere programma dat de radio vasthoudt": "Beendet das andere Programm, das das Funkgerät belegt",
  "Klik: digimode kiezen": "Klick: Digitalbetriebsart wählen",
  "RADE: digitale spraak van FreeDV": "RADE: digitale Sprache von FreeDV",
  "MHz of kHz": "MHz oder kHz",
  "Volume. Muiswiel = 1 dB, Shift = 10 dB, dubbelklik = 0 dB. Boven +30 dB kunnen sterke signalen vervormen.":
    "Lautstärke. Mausrad = 1 dB, Umschalt = 10 dB, Doppelklick = 0 dB. Über +30 dB können starke Signale verzerren.",
  "Leveler: maakt zacht geluid tot +24 dB luider en houdt sterke signalen binnen de perken (limiter)":
    "Leveler: hebt leisen Ton um bis zu +24 dB an und hält starke Signale im Zaum (Limiter)",
  "Zendfilter: de audio-bandbreedte van je eigen signaal. Het ontvangstfilter kies je met de knoppen naast de modes.":
    "Sendefilter: die NF-Bandbreite deines eigenen Signals. Das Empfangsfilter wählst du mit den Tasten neben den Betriebsarten.",
  "Microfoon van deze browser gebruiken om te zenden": "Mikrofon dieses Browsers zum Senden verwenden",
  "Microfoonniveau (piek)": "Mikrofonpegel (Spitze)",
  "Vasthouden om te zenden (of de spatiebalk)": "Gedrückt halten zum Senden (oder die Leertaste)",
  "Buffer in de browser: groeit bij haperingen, krimpt weer als het rustig is": "Puffer im Browser: wächst bei Aussetzern, schrumpft wieder, wenn es ruhig ist",
  // DSP-Vorbereitung
  "DSP wordt voorbereid": "DSP wird vorbereitet",
  "— eenmalig na de eerste start of een update; de radio is daarna direct te gebruiken.": "— einmalig nach dem ersten Start oder einem Update; danach ist das Funkgerät sofort bereit.",
  "ongeveer {0}%": "etwa {0} %",
  "nog ca. {0}": "noch ca. {0}",
  "DSP-voorbereiding (FFTW) mislukt: {0}": "DSP-Vorbereitung (FFTW) fehlgeschlagen: {0}",
  // Schließen
  "BoltStation sluiten": "BoltStation schließen",
  "In de tray lopen de engine en de webtoegang door; je opent BoltStation weer via het tray-icoon.":
    "Im Infobereich laufen Engine und Webzugang weiter; BoltStation öffnest du wieder über das Symbol im Infobereich.",
  "Naar de tray": "In den Infobereich",
  "Afsluiten": "Beenden",
  "Annuleren": "Abbrechen",
  "Keuze onthouden (aan te passen in Instellingen → Web)": "Auswahl merken (änderbar unter Einstellungen → Web)",
  // Darstellung
  "Taal": "Sprache",
  "Kleurthema": "Farbschema",
  "Donker (standaard)": "Dunkel (Standard)",
  "Nacht (rood, gedimd)": "Nacht (rot, gedimmt)",
  "Blauw": "Blau",
  "Licht": "Hell",
  "Hoog contrast": "Hoher Kontrast",
  "De taal geldt voor alle vensters; die laden daarvoor even opnieuw. Nog niet alle vensters zijn vertaald: wat nog niet vertaald is, blijft Nederlands.":
    "Die Sprache gilt für alle Fenster, die dafür kurz neu laden. Noch nicht alle Fenster sind übersetzt: was noch nicht auf Deutsch vorliegt, erscheint auf Englisch oder Niederländisch.",
  "Het thema geldt meteen voor alle vensters. Nacht is rood en gedimd, zodat je ogen in het donker gewend blijven.":
    "Das Farbschema gilt sofort für alle Fenster. Nacht ist rot und gedimmt, damit deine Augen an die Dunkelheit gewöhnt bleiben.",
  "Toegangscode": "Zugangscode",
  "Hoofdscherm": "Hauptfenster",
  "Compact": "Kompakt",
  "Uitgebreid": "Ausführlich",
  "Compact: band, mode, filter, AGC en stap als één regel die je openklapt (met vastzetten), één meter en de spectrum-instellingen onder het tandwiel. Uitgebreid: alle knoppen zichtbaar, zoals vroeger.":
    "Kompakt: Band, Betriebsart, Filter, AGC und Schrittweite als eine Zeile zum Aufklappen (anheftbar), ein Instrument und die Spektrum-Einstellungen unter dem Zahnrad. Ausführlich: alle Tasten sichtbar, wie bisher.",
  "stap": "Schritt",
  "Vastgezet; klik om los te maken": "Angeheftet; klicken zum Lösen",
  "Klik om te kiezen": "Klicken zum Auswählen",
  "Losmaken": "Lösen",
  "Vastzetten: blijft open": "Anheften: bleibt offen",
  "losmaken": "lösen",
  "vastzetten": "anheften",
  "ADC- en AGC-balken tonen": "ADC- und AGC-Balken zeigen",
  "Alleen de S-meter tonen": "Nur das S-Meter zeigen",
  "Zendinstellingen die je zelden verandert": "Sendeeinstellungen, die du selten änderst",
  "verder": "weiter",
  "met BoltStation-patches": "mit BoltStation-Patches",
  "BoltStation wordt gemaakt met veel liefde voor de radio, en nog meer koffie. Een flink deel van de code is geschreven met een dampende mok naast het toetsenbord en een S9+ signaal in de koptelefoon.":
    "BoltStation entsteht mit viel Liebe zum Funk, und noch mehr Kaffee. Ein guter Teil des Codes wurde mit einer dampfenden Tasse neben der Tastatur und einem S9+-Signal im Kopfhörer geschrieben.",
  "Heb je plezier van BoltStation en wil je de koffiepot vol houden? Trakteer me dan op een kopje via Ko-fi. Elke kop wordt dankbaar opgedronken, en meestal komt er een nieuwe functie uit.":
    "Gefällt dir BoltStation und möchtest du die Kaffeekanne voll halten? Spendier mir eine Tasse über Ko-fi. Jede Tasse wird dankbar getrunken, und meistens entsteht daraus eine neue Funktion.",
  "Geen koffie? Ook goed: een QSO, een bugmelding of een idee op GitHub is net zo welkom. 73, Joeri (PE5JW)":
    "Kein Kaffee? Auch gut: ein QSO, eine Fehlermeldung oder eine Idee auf GitHub ist genauso willkommen. 73, Joeri (PE5JW)",
  "BoltStation · MIT-licentie · de engine valt onder de GPL (zie NOTICE.md en de releasepagina voor de broncode).":
    "BoltStation · MIT-Lizenz · die Engine steht unter der GPL (siehe NOTICE.md und die Release-Seite für den Quellcode).",
};
