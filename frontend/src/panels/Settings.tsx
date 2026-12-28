import { WebPanel } from "./Web";
import { AboutPanel } from "./About";
import { AppearancePanel } from "./Appearance";
import { MacrosPanel } from "./Macros";
import { T } from "../i18n";
import { RadeMicSettings } from "./Rade";
import { useEffect, useState } from "react";
import { AgcControls } from "./Agc";
import { AudioPanel } from "./Audio";
import { CwSettingsPanel } from "./Cw";
import { AudioBridge } from "./AudioBridge";
import { DexpControls } from "./Dexp";
import { DvkEditor } from "./Dvk";
import { DigCenterToggle, DspControls, FilterPhaseControls, NotchList } from "./Dsp";
import { HardwarePanel } from "./Hardware";
import { MidiSettings } from "./MidiSettings";
import { LinksPanel } from "./Links";
import { MemoryPanel } from "./Memory";
import { PureSignalPanel } from "./PureSignal";
import { StationPanel } from "./Station";

/** DSP-inhoud, gedeeld door het DSP-venster en het tabblad in Instellingen. */
export function DspPanel() {
  return (
    <div className="panel-body">
      <h3>{T("Ruisonderdrukking")}</h3>
      <DspControls />
      <h3>{T("Notches")}</h3>
      <NotchList />
      <h3>{T("AGC")}</h3>
      <AgcControls full />
      <h3>{T("Filterfase")}</h3>
      <FilterPhaseControls />
      <h3>{T("Panadapter")}</h3>
      <DigCenterToggle />
    </div>
  );
}

const TABS = [
  { id: "station", title: T("Station") },
  { id: "audio", title: T("Audio") },
  { id: "dsp", title: T("DSP") },
  { id: "ps", title: "PureSignal" },
  { id: "hardware", title: T("Hardware") },
  { id: "memory", title: T("Geheugen") },
  { id: "midi", title: T("MIDI") },
  { id: "links", title: T("Koppelingen") },
  { id: "web", title: T("Web") },
  { id: "dvk", title: T("DVK") },
  { id: "macros", title: T("Macro's") },
  { id: "cw", title: T("CW") },
  { id: "look", title: T("Weergave") },
  { id: "about", title: T("Over") },
] as const;
type TabId = (typeof TABS)[number]["id"];

const TAB_KEY = "boltstation.settingsTab";

function initialTab(): TabId {
  const q = new URLSearchParams(location.search).get("tab");
  const saved = q ?? localStorage.getItem(TAB_KEY);
  return (TABS.find((t) => t.id === saved)?.id ?? "station") as TabId;
}

/** Instellingen: alles in één venster, met tabbladen links. */
export function SettingsPanel() {
  const [tab, setTab] = useState<TabId>(initialTab);
  // een ander venster vraagt om een bepaald tabblad (bv. WSPR → Station)
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let off: (() => void) | null = null;
    let dead = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<string>("boltstation-settings-tab", (e) => {
        const t = TABS.find((x) => x.id === e.payload);
        if (t) setTab(t.id);
      }).then((u) => (dead ? u() : (off = u))),
    );
    return () => {
      dead = true;
      off?.();
    };
  }, []);
  const choose = (t: TabId) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* niet erg */
    }
  };
  return (
    <div className="settings">
      <nav className="settings-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "on" : "ghost"} onClick={() => choose(t.id)}>
            {T(t.title)}
          </button>
        ))}
      </nav>
      <div className="settings-content">
        {tab === "station" ? (
          <StationPanel />
        ) : tab === "audio" ? (
          <div>
            <AudioPanel />
            <div className="panel-body">
              <h3>{T("Ruispoort microfoon (DEXP)")}</h3>
              <DexpControls />
              <h3>{T("Extra audio in/uit (andere programma's)")}</h3>
              <AudioBridge />
              <h3>{T("RADE-microfoon")}</h3>
              <RadeMicSettings />
            </div>
          </div>
        ) : tab === "dsp" ? (
          <DspPanel />
        ) : tab === "ps" ? (
          <PureSignalPanel />
        ) : tab === "hardware" ? (
          <HardwarePanel />
        ) : tab === "cw" ? (
          <CwSettingsPanel />
        ) : tab === "dvk" ? (
          <div className="panel-body">
            <h3>{T("Spraakgeheugen (DVK)")}</h3>
            <DvkEditor />
          </div>
        ) : tab === "macros" ? (
          <MacrosPanel />
        ) : tab === "look" ? (
          <AppearancePanel />
        ) : tab === "about" ? (
          <AboutPanel />
        ) : tab === "web" ? (
          <WebPanel />
        ) : tab === "links" ? (
          <LinksPanel />
        ) : tab === "memory" ? (
          <MemoryPanel />
        ) : (
          <div className="panel-body midi-page">
            <h3>{T("MIDI")}</h3>
            <MidiSettings />
          </div>
        )}
      </div>
    </div>
  );
}
