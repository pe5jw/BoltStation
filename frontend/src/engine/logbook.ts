
import { T } from "../i18n";// Logboek en contest-definities. Opslag gaat via de app (<install>/data/log), niet via internet.

const tauri = () => import("@tauri-apps/api/core");
export const hasLogStorage = () => "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await tauri();
  return invoke<T>(cmd, args);
}

// ── Typen ───────────────────────────────────────────────────────────────

export interface Qso {
  id: string;
  /** ISO-tijd UTC */
  time: string;
  call: string;
  freqHz: number;
  band: string;
  /** CW | SSB | RTTY | FM | AM | DIG */
  mode: string;
  rstS: string;
  rstR: string;
  /** verzonden uitwisseling (zonder RST), bv. "014" of "14" of "ZH" */
  exchS: string;
  /** ontvangen uitwisseling (zonder RST) */
  exchR: string;
  name?: string;
  comment?: string;
  /** volgnummer dat werd verzonden (contests met nummers) */
  nrS?: number;
  run?: boolean;
  dupe?: boolean;
}

export interface LogMeta {
  id: string;
  name: string;
  /** id uit CONTESTS, of "log" voor het gewone logboek */
  contest: string;
  mycall: string;
  /** eigen uitwisseling: zone, provincie, vermogen, of vrije tekst */
  myExch: string;
  /** CW/SSB/RTTY/MIXED (alleen voor Cabrillo) */
  category: string;
  operators?: string;
  created: string;
  macros?: Macros;
  qsoCount?: number;
}

export interface Macros {
  run: string[];
  sp: string[];
}

export interface ContestDef {
  id: string;
  name: string;
  /** Cabrillo CONTEST: naam */
  cabrillo: string;
  modes: ("CW" | "SSB" | "RTTY")[];
  /** wat je zelf verstuurt naast RST */
  sent: "nr" | "myexch" | "pacc";
  /** label en hulp voor het ontvangen veld */
  rcvLabel: string;
  rcvHint: string;
  /** label van je eigen uitwisseling (bij sent = myexch/pacc) */
  myExchLabel?: string;
  myExchHint?: string;
  /** dubbel = zelfde call op dezelfde band (en mode, bij bandmode) */
  dupeBy: "band" | "bandmode" | "none";
}

export const CONTESTS: ContestDef[] = [
  { id: "log", name: "Logboek (geen contest)", cabrillo: "", modes: ["CW", "SSB", "RTTY"], sent: "myexch", rcvLabel: "naam", rcvHint: T("naam van de operator"), dupeBy: "none" },
  {
    id: "pacc", name: "PACC", cabrillo: "PACC", modes: ["CW", "SSB"], sent: "pacc",
    rcvLabel: "prov/nr", rcvHint: T("PA-station: provincie (GR FR DR OV GD UT NH ZH ZL NB LB FL), anderen: volgnummer"),
    myExchLabel: "provincie", myExchHint: T("Je eigen provincie, bv. ZH"), dupeBy: "bandmode",
  },
  { id: "cqww-cw", name: "CQ WW DX CW", cabrillo: "CQ-WW-CW", modes: ["CW"], sent: "myexch", rcvLabel: "zone", rcvHint: T("CQ-zone (1…40)"), myExchLabel: "CQ-zone", myExchHint: T("Nederland = 14"), dupeBy: "band" },
  { id: "cqww-ssb", name: "CQ WW DX SSB", cabrillo: "CQ-WW-SSB", modes: ["SSB"], sent: "myexch", rcvLabel: "zone", rcvHint: T("CQ-zone (1…40)"), myExchLabel: "CQ-zone", myExchHint: T("Nederland = 14"), dupeBy: "band" },
  {
    id: "cqww-rtty", name: "CQ WW RTTY", cabrillo: "CQ-WW-RTTY", modes: ["RTTY"], sent: "myexch",
    rcvLabel: T("zone (staat)"), rcvHint: T("CQ-zone; W/VE ook staat/provincie, bv. 5 TX"), myExchLabel: "CQ-zone", myExchHint: T("Nederland = 14"), dupeBy: "band",
  },
  { id: "wpx-cw", name: "CQ WPX CW", cabrillo: "CQ-WPX-CW", modes: ["CW"], sent: "nr", rcvLabel: "nr", rcvHint: "volgnummer", dupeBy: "band" },
  { id: "wpx-ssb", name: "CQ WPX SSB", cabrillo: "CQ-WPX-SSB", modes: ["SSB"], sent: "nr", rcvLabel: "nr", rcvHint: "volgnummer", dupeBy: "band" },
  { id: "wpx-rtty", name: "CQ WPX RTTY", cabrillo: "CQ-WPX-RTTY", modes: ["RTTY"], sent: "nr", rcvLabel: "nr", rcvHint: "volgnummer", dupeBy: "band" },
  {
    id: "iaru", name: "IARU HF Championship", cabrillo: "IARU-HF", modes: ["CW", "SSB"], sent: "myexch",
    rcvLabel: "ITU/HQ", rcvHint: T("ITU-zone, of HQ-afkorting (bv. VERON, IARU)"), myExchLabel: "ITU-zone", myExchHint: T("Nederland = 27"), dupeBy: "bandmode",
  },
  {
    id: "arrldx-cw", name: "ARRL DX CW", cabrillo: "ARRL-DX-CW", modes: ["CW"], sent: "myexch",
    rcvLabel: "staat/prov", rcvHint: T("W/VE: staat of provincie, bv. CT, ON"), myExchLabel: "vermogen", myExchHint: T("Vermogen, bv. 100 of KW"), dupeBy: "band",
  },
  {
    id: "arrldx-ssb", name: "ARRL DX SSB", cabrillo: "ARRL-DX-SSB", modes: ["SSB"], sent: "myexch",
    rcvLabel: "staat/prov", rcvHint: T("W/VE: staat of provincie"), myExchLabel: "vermogen", myExchHint: T("Vermogen, bv. 100"), dupeBy: "band",
  },
  { id: "arrl-rtty", name: "ARRL RTTY Roundup", cabrillo: "ARRL-RTTY", modes: ["RTTY"], sent: "nr", rcvLabel: "staat/nr", rcvHint: T("W/VE: staat of provincie, anderen: volgnummer"), dupeBy: "band" },
  { id: "serial", name: "Algemeen (RST + nummer)", cabrillo: "", modes: ["CW", "SSB", "RTTY"], sent: "nr", rcvLabel: "nr", rcvHint: "volgnummer", dupeBy: "bandmode" },
  { id: "free", name: "Vrije uitwisseling", cabrillo: "", modes: ["CW", "SSB", "RTTY"], sent: "myexch", rcvLabel: "uitwisseling", rcvHint: T("wat het tegenstation geeft"), myExchLabel: T("mijn uitwisseling"), dupeBy: "bandmode" },
];

export const contestDef = (id: string) => CONTESTS.find((c) => c.id === id) ?? CONTESTS[0];

export const PACC_PROVINCES = ["GR", "FR", "DR", "OV", "GD", "UT", "NH", "ZH", "ZL", "NB", "LB", "FL"];
/** Nederlandse roepnamen: PA…PI (ook met prefix/suffix, bv. PA/DL1ABC is geen NL-station) */
export const isDutchCall = (call: string) => /^P[A-I][0-9]/i.test(call.split("/").find((p) => /\d/.test(p)) ?? call);

export const DEFAULT_MACROS: Macros = {
  // F1…F8; {MYCALL} {CALL} {RST} {EXCH} {NR}
  run: ["CQ {MYCALL} {MYCALL} TEST", "{RST} {EXCH}", "TU {MYCALL}", "{MYCALL}", "{CALL}", "AGN?", "?", "NR?"],
  sp: ["CQ {MYCALL} {MYCALL} TEST", "{RST} {EXCH}", "TU", "{MYCALL}", "{CALL}", "AGN?", "?", "NR?"],
};
export const MACRO_LABELS = ["CQ", "uitw.", "TU", "mijn call", "zijn call", "AGN?", "?", "NR?"];

// ── Band / mode ─────────────────────────────────────────────────────────

const BAND_EDGES: [number, number, string][] = [
  [1.8, 2.0, "160m"], [3.5, 4.0, "80m"], [5.3, 5.45, "60m"], [7.0, 7.3, "40m"], [10.1, 10.15, "30m"], [14.0, 14.35, "20m"],
  [18.068, 18.168, "17m"], [21.0, 21.45, "15m"], [24.89, 24.99, "12m"], [28.0, 29.7, "10m"], [50, 54, "6m"], [70, 71, "4m"],
  [144, 148, "2m"], [430, 440, "70cm"],
];
export function bandOf(hz: number) {
  const mhz = hz / 1e6;
  return BAND_EDGES.find(([a, b]) => mhz >= a && mhz <= b)?.[2] ?? `${mhz.toFixed(3)}MHz`;
}

/** Gekozen digimode onder DIGL/DIGU (zelfde sleutel als engine/digmode.ts). */
function digLogMode() {
  let sub = "rtty";
  try {
    sub = localStorage.getItem("boltstation.digSub") ?? "rtty";
  } catch {
    /* standaard RTTY */
  }
  if (sub === "psk") return pskLogMode();
  if (sub === "hell") return hellLogMode();
  return ({ rtty: "RTTY", sstv: "SSTV", wspr: "WSPR", ft8: "FT8", ft4: "FT4" } as Record<string, string>)[sub] ?? "RTTY";
}
/** PSK-variant uit de instellingen van het PSK-venster. */
function pskLogMode() {
  try {
    const m = JSON.parse(localStorage.getItem("boltstation.psk") ?? "{}").mode as string | undefined;
    return ({ bpsk63: "PSK63", bpsk125: "PSK125", qpsk31: "QPSK31" } as Record<string, string>)[m ?? ""] ?? "PSK31";
  } catch {
    return "PSK31";
  }
}
/** Hell-variant uit de instellingen van het Hell-venster (ADIF-submodes). */
function hellLogMode() {
  try {
    const m = JSON.parse(localStorage.getItem("boltstation.hell") ?? "{}").mode as string | undefined;
    return ({ slow: "SLOWHELL", x5: "HELLX5", x9: "HELLX9", fsk245: "FSKHELL", fsk105: "FSKHELL", hell80: "HELL80" } as Record<string, string>)[m ?? ""] ?? "HELL";
  } catch {
    return "HELL";
  }
}
/** Tekstmodes waarin BoltStation zelf macro's zendt. */
export const isPskMode = (m: string) => m === "PSK31" || m === "PSK63" || m === "PSK125" || m === "QPSK31";

/** Engine-mode → logmode */
export function logMode(m: string | undefined) {
  switch (m) {
    case "CWU": case "CWL": return "CW";
    case "USB": case "LSB": return "SSB";
    case "AM": case "SAM": return "AM";
    case "FM": return "FM";
    case "DIGU": case "DIGL": return digLogMode();
    case "FreeDv": return "FREEDV";
    default: return m ?? "SSB";
  }
}
export const defaultRst = (mode: string) =>
  mode === "CW" || mode === "RTTY" || isPskMode(mode) || mode.includes("HELL") ? "599" : mode === "SSTV" ? "595" : mode === "FT8" || mode === "FT4" || mode === "WSPR" ? "-10" : "59";

// ── Dupes / tellingen ───────────────────────────────────────────────────

export function isDupe(qsos: Qso[], call: string, band: string, mode: string, def: ContestDef, exceptId?: string) {
  if (def.dupeBy === "none" || !call) return false;
  const c = call.toUpperCase();
  return qsos.some((q) => q.id !== exceptId && q.call === c && q.band === band && (def.dupeBy === "band" || q.mode === mode));
}

/** Eerdere QSO's met deze call (alle banden), nieuwste eerst */
export const workedBefore = (qsos: Qso[], call: string) => (call.length < 3 ? [] : qsos.filter((q) => q.call === call.toUpperCase()).reverse());

/** QSO's per uur over de laatste `minutes` minuten */
export function rate(qsos: Qso[], minutes: number, now = Date.now()) {
  const from = now - minutes * 60_000;
  const n = qsos.filter((q) => Date.parse(q.time) >= from).length;
  return Math.round((n * 60) / minutes);
}

export const nextNr = (qsos: Qso[]) => qsos.reduce((m, q) => Math.max(m, q.nrS ?? 0), 0) + 1;

// ── Opslag ──────────────────────────────────────────────────────────────

export const listLogs = () => call<LogMeta[]>("log_list");
export async function loadLog(id: string) {
  const r = await call<{ meta: LogMeta | null; qsos: Qso[] }>("log_load", { id });
  return r;
}
export const saveMeta = (m: LogMeta) => call<void>("log_save_meta", { id: m.id, meta: { ...m, qsoCount: undefined } });
export const putQso = (logId: string, q: Qso) => call<void>("log_put_qso", { id: logId, qso: q });
export const deleteQso = (logId: string, qsoId: string) => call<void>("log_delete_qso", { id: logId, qsoIdArg: qsoId });
export const deleteLog = (logId: string) => call<void>("log_delete", { id: logId });
export const exportFile = (fileName: string, content: string) => call<string>("log_export", { fileName, content });

export interface LogSettings {
  n1mm?: { enabled: boolean; target: string; station?: string };
  wsjtx?: { enabled: boolean; port: number };
  activeLog?: string;
}
export const getLogSettings = () => call<LogSettings>("log_settings");
export const setLogSettings = (settings: LogSettings) => call<void>("log_set_settings", { settings });

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ── Exports ─────────────────────────────────────────────────────────────

const adifField = (k: string, v: string | number | undefined) => {
  if (v === undefined || v === null || v === "") return "";
  const s = String(v);
  return `<${k}:${new TextEncoder().encode(s).length}>${s} `;
};
/** Logmode → ADIF MODE + SUBMODE (ADIF 3.1: PSK31 is een submode van PSK, FT4 van MFSK). */
export function adifModeOf(m: string): { mode: string; sub?: string } {
  switch (m) {
    case "FREEDV": return { mode: "DIGITALVOICE", sub: "FREEDV" };
    case "PSK31": case "PSK63": case "PSK125": case "QPSK31": return { mode: "PSK", sub: m };
    case "SLOWHELL": case "HELLX5": case "HELLX9": case "FSKHELL": case "HELL80": return { mode: "HELL", sub: m };
    case "FT4": return { mode: "MFSK", sub: "FT4" };
    default: return { mode: m };
  }
}

/** Eigen stationsgegevens voor in de ADIF-export (Instellingen → Station). */
export interface AdifStation {
  callsign?: string;
  grid?: string;
  name?: string;
  qth?: string;
}

export function toAdif(meta: LogMeta, qsos: Qso[], st: AdifStation = {}) {
  const myCall = meta.mycall || st.callsign || "";
  const head = `BoltStation ADIF export\n${adifField("ADIF_VER", "3.1.4")}${adifField("PROGRAMID", "BoltStation")}<EOH>\n`;
  const def = contestDef(meta.contest);
  const body = qsos
    .map((q) => {
      const t = new Date(q.time);
      const date = t.toISOString().slice(0, 10).replace(/-/g, "");
      const time = t.toISOString().slice(11, 19).replace(/:/g, "");
      return (
        adifField("CALL", q.call) +
        adifField("QSO_DATE", date) +
        adifField("TIME_ON", time) +
        adifField("BAND", q.band) +
        adifField("FREQ", (q.freqHz / 1e6).toFixed(6)) +
        adifField("MODE", adifModeOf(q.mode).mode) +
        adifField("SUBMODE", adifModeOf(q.mode).sub) +
        adifField("RST_SENT", q.rstS) +
        adifField("RST_RCVD", q.rstR) +
        adifField("STATION_CALLSIGN", myCall) +
        adifField("MY_GRIDSQUARE", st.grid) +
        adifField("MY_NAME", st.name) +
        adifField("MY_CITY", st.qth) +
        (def.id === "log" ? adifField("NAME", q.exchR || q.name) : adifField("STX_STRING", q.exchS) + adifField("SRX_STRING", q.exchR)) +
        (q.nrS ? adifField("STX", q.nrS) : "") +
        (def.cabrillo ? adifField("CONTEST_ID", def.cabrillo) : "") +
        adifField("COMMENT", q.comment) +
        "<EOR>"
      );
    })
    .join("\n");
  return head + body + "\n";
}

const cabMode = (m: string) => (m === "CW" ? "CW" : m === "RTTY" ? "RY" : m === "SSB" || m === "AM" || m === "FM" || m === "FREEDV" ? "PH" : "DG");
const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));

export function toCabrillo(meta: LogMeta, qsos: Qso[]) {
  const def = contestDef(meta.contest);
  const lines = [
    "START-OF-LOG: 3.0",
    `CONTEST: ${def.cabrillo || meta.name.toUpperCase().replace(/\s+/g, "-")}`,
    `CALLSIGN: ${meta.mycall}`,
    `CATEGORY-OPERATOR: ${meta.operators && meta.operators.split(/\s+/).filter(Boolean).length > 1 ? "MULTI-OP" : "SINGLE-OP"}`,
    `CATEGORY-MODE: ${meta.category || "MIXED"}`,
    "CATEGORY-BAND: ALL",
    "CATEGORY-POWER: HIGH",
    `CLAIMED-SCORE: 0`,
    meta.operators ? `OPERATORS: ${meta.operators}` : "",
    "CREATED-BY: BoltStation",
  ].filter(Boolean);
  for (const q of qsos.filter((x) => !x.dupe)) {
    const t = new Date(q.time).toISOString();
    lines.push(
      [
        "QSO:",
        pad(String(Math.round(q.freqHz / 1000)), 5),
        cabMode(q.mode),
        t.slice(0, 10),
        t.slice(11, 16).replace(":", ""),
        pad(meta.mycall, 13),
        pad(q.rstS, 3),
        pad(q.exchS, 6),
        pad(q.call, 13),
        pad(q.rstR, 3),
        q.exchR,
      ].join(" "),
    );
  }
  lines.push("END-OF-LOG:");
  return lines.join("\r\n") + "\r\n";
}

// ── N1MM-compatibele UDP-berichten (alleen als aangezet; via de app) ─────

const esc = (s: string | number | undefined) => String(s ?? "").replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** N1MM-band: MHz-getal zoals 3.5, 14, 28 */
const n1mmBand = (hz: number) => {
  const b = bandOf(hz);
  const map: Record<string, string> = { "160m": "1.8", "80m": "3.5", "60m": "5", "40m": "7", "30m": "10", "20m": "14", "17m": "18", "15m": "21", "12m": "24", "10m": "28", "6m": "50", "4m": "70", "2m": "144", "70cm": "432" };
  return map[b] ?? (hz / 1e6).toFixed(0);
};

export function n1mmContact(meta: LogMeta, q: Qso, station: string, kind: "contactinfo" | "contactreplace" = "contactinfo") {
  const f10 = Math.round(q.freqHz / 10);
  const def = contestDef(meta.contest);
  return `<?xml version="1.0" encoding="utf-8"?>
<${kind}>
<app>BoltStation</app>
<contestname>${esc(def.cabrillo || "DXLOG")}</contestname>
<contestnr>1</contestnr>
<timestamp>${esc(q.time.slice(0, 19).replace("T", " "))}</timestamp>
<mycall>${esc(meta.mycall)}</mycall>
<band>${n1mmBand(q.freqHz)}</band>
<rxfreq>${f10}</rxfreq>
<txfreq>${f10}</txfreq>
<operator>${esc(meta.mycall)}</operator>
<mode>${esc(q.mode === "SSB" ? (q.freqHz < 10e6 ? "LSB" : "USB") : q.mode)}</mode>
<call>${esc(q.call)}</call>
<snt>${esc(q.rstS)}</snt>
<sntnr>${q.nrS ?? 0}</sntnr>
<rcv>${esc(q.rstR)}</rcv>
<rcvnr>${/^\d+$/.test(q.exchR) ? Number(q.exchR) : 0}</rcvnr>
<exchange1>${esc(q.exchR)}</exchange1>
<comment>${esc(q.comment)}</comment>
<name>${esc(q.name)}</name>
<radionr>1</radionr>
<IsRunQSO>${q.run ? 1 : 0}</IsRunQSO>
<StationName>${esc(station)}</StationName>
<ID>${esc(q.id)}</ID>
<IsOriginal>True</IsOriginal>
</${kind}>`;
}

export function n1mmRadio(p: { freqHz: number; mode: string; tx: boolean; mycall: string; station: string; running: boolean }) {
  const f10 = Math.round(p.freqHz / 10);
  return `<?xml version="1.0" encoding="utf-8"?>
<RadioInfo>
<app>BoltStation</app>
<StationName>${esc(p.station)}</StationName>
<RadioNr>1</RadioNr>
<Freq>${f10}</Freq>
<TXFreq>${f10}</TXFreq>
<Mode>${esc(p.mode)}</Mode>
<OpCall>${esc(p.mycall)}</OpCall>
<IsRunning>${p.running ? "True" : "False"}</IsRunning>
<FocusEntry>0</FocusEntry>
<Antenna>0</Antenna>
<Rotors></Rotors>
<FocusRadioNr>1</FocusRadioNr>
<IsStereo>False</IsStereo>
<IsSplit>False</IsSplit>
<ActiveRadioNr>1</ActiveRadioNr>
<IsTransmitting>${p.tx ? "True" : "False"}</IsTransmitting>
<FunctionKeyCaption></FunctionKeyCaption>
<RadioName>Hermes-Lite 2</RadioName>
<AuxAntSelected>-1</AuxAntSelected>
<AuxAntSelectedName></AuxAntSelectedName>
<IsConnected>True</IsConnected>
</RadioInfo>`;
}

export async function n1mmSend(xml: string) {
  if (!hasLogStorage()) return;
  await call<void>("n1mm_send", { xml }).catch(() => {});
}

/** In het TRX-venster: elke 2 s de radiostand als N1MM-<RadioInfo> uitzenden (als aangezet). */
export function startN1mmRadioInfo(engine: import("./client").EngineClient) {
  if (!hasLogStorage()) return () => {};
  let settings: LogSettings = {};
  let mycall = "";
  let last = "";
  let lastSent = 0;
  const refresh = async () => {
    settings = await getLogSettings().catch(() => ({}));
    const r = await fetch(`${engine.baseUrl}/api/operator`).then((x) => x.json()).catch(() => null);
    mycall = r?.callsign ?? "";
  };
  void refresh();
  const r = window.setInterval(refresh, 10_000);
  const t = window.setInterval(() => {
    if (!settings.n1mm?.enabled) return;
    const s = engine.state.get();
    if (!s || s.status !== "Connected") return;
    const m = engine.mox.get();
    const xml = n1mmRadio({
      freqHz: s.vfoHz,
      mode: s.mode,
      tx: m.mox || m.tun,
      mycall,
      station: settings.n1mm.station || "BoltStation",
      running: false,
    });
    if (xml !== last || Date.now() - lastSent > 10_000) {
      last = xml;
      lastSent = Date.now();
      void n1mmSend(xml);
    }
  }, 2000);
  return () => {
    window.clearInterval(r);
    window.clearInterval(t);
  };
}

// ── ADIF lezen / WSJT-X ─────────────────────────────────────────────────

/** Eén ADIF-record (of tekst met header) → velden in hoofdletters. */
export function parseAdifRecord(text: string): Record<string, string> {
  const body = text.includes("<EOH>") || text.includes("<eoh>") ? text.split(/<eoh>/i)[1] : text;
  const out: Record<string, string> = {};
  const re = /<([A-Za-z0-9_]+):(\d+)(?::[A-Za-z])?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const len = Number(m[2]);
    out[m[1].toUpperCase()] = body.substr(re.lastIndex, len);
    re.lastIndex += len;
  }
  return out;
}

export const LOG_CHANGED = "boltstation.logChanged";

/** In het TRX-venster: QSO's die WSJT-X logt in het actieve BoltStation-log zetten. */
export function startWsjtxImport() {
  if (!hasLogStorage()) return () => {};
  let unlisten: (() => void) | null = null;
  const recent = new Map<string, number>();
  void import("@tauri-apps/api/event").then(({ listen }) =>
    listen<{ id: string; adif: string }>("wsjtx-qso", async (ev) => {
      const f = parseAdifRecord(ev.payload.adif);
      const call = (f.CALL ?? "").toUpperCase().trim();
      if (!call) return;
      const d = f.QSO_DATE ?? new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const t = (f.TIME_ON ?? "000000").padEnd(6, "0");
      const time = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}Z`).toISOString();
      const key = `${call}|${time}`;
      if (recent.has(key)) return; // zelfde QSO twee keer ontvangen
      recent.set(key, Date.now());
      const s = await getLogSettings();
      const id = s.activeLog ?? "logboek";
      const { meta, qsos } = await loadLog(id);
      if (!meta) return;
      const def = contestDef(meta.contest);
      const freqHz = Math.round(parseFloat(f.FREQ ?? "0") * 1e6);
      const mode = (f.SUBMODE || f.MODE || "DIG").toUpperCase();
      const band = freqHz ? bandOf(freqHz) : (f.BAND ?? "").toLowerCase();
      const q: Qso = {
        id: newId(),
        time,
        call,
        freqHz,
        band,
        mode,
        rstS: f.RST_SENT ?? "",
        rstR: f.RST_RCVD ?? "",
        exchS: f.STX_STRING ?? (f.STX ? String(f.STX) : ""),
        exchR: (f.SRX_STRING ?? (f.SRX ? String(f.SRX) : "")) || (def.id === "log" ? f.NAME ?? "" : f.GRIDSQUARE ?? ""),
        name: f.NAME || undefined,
        comment: [f.GRIDSQUARE ? `grid ${f.GRIDSQUARE}` : "", f.COMMENT ?? "", "via WSJT-X"].filter(Boolean).join(" · "),
        dupe: def.id !== "log" ? isDupe(qsos, call, band, mode, def) : undefined,
      };
      await putQso(id, q);
      void n1mmSend(n1mmContact({ ...meta, id }, q, s.n1mm?.station || meta.name));
      try {
        localStorage.setItem(LOG_CHANGED, JSON.stringify({ id, call, t: Date.now() }));
      } catch {
        /* niet erg */
      }
    }),
  ).then((u) => (unlisten = u));
  return () => unlisten?.();
}
