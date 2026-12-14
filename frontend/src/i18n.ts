// Taal en kleurthema (Instellingen → Weergave). Beide staan in localStorage en
// gelden voor alle vensters: een wijziging in het ene venster zet de andere
// vensters mee (storage-event).
//
// Vertalen: zet tekst in T("Nederlandse tekst"). Staat de Engelse vertaling in
// EN, dan verschijnt die bij taal "en"; anders blijft het Nederlands staan.

export type Lang = "nl" | "en";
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

export const lang: Lang = read(LANG_KEY) === "en" ? "en" : "nl";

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
  window.addEventListener("storage", (e) => {
    if (e.key === THEME_KEY) applyTheme();
    if (e.key === LANG_KEY && (e.newValue === "en" ? "en" : "nl") !== lang) location.reload();
  });
}

/** Vertaal een Nederlandse tekst. `{0}`, `{1}` … worden vervangen door `args`. */
export function T(nl: string, ...args: (string | number)[]): string {
  const s = lang === "en" ? EN[nl] ?? nl : nl;
  return args.length ? s.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? "")) : s;
}

const EN: Record<string, string> = {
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
