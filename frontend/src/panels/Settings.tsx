import { WebPanel } from "./Web";
import { AboutPanel } from "./About";
import { AppearancePanel } from "./Appearance";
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
import { StationPanel } from "./Station";

/** DSP-inhoud, gedeeld door het DSP-venster en het tabblad in Instellingen. */
export function DspPanel() {
  return (
    <div className="panel-body">
      <h3>Ruisonderdrukking</h3>
      <DspControls />
      <h3>Notches</h3>
      <NotchList />
      <h3>AGC</h3>
      <AgcControls full />
      <h3>Filterfase</h3>
      <FilterPhaseControls />
      <h3>Panadapter</h3>
      <DigCenterToggle />
    </div>
  );
}

const TABS = [
  { id: "station", title: "Station" },
  { id: "audio", title: "Audio" },
  { id: "dsp", title: "DSP" },
  { id: "hardware", title: "Hardware" },
  { id: "memory", title: "Geheugen" },
  { id: "midi", title: "MIDI" },
  { id: "links", title: "Koppelingen" },
  { id: "web", title: "Web" },
  { id: "dvk", title: "DVK" },
  { id: "cw", title: "CW" },
  { id: "look", title: "Weergave" },
  { id: "about", title: "Over" },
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
              <h3>Ruispoort microfoon (DEXP)</h3>
              <DexpControls />
              <h3>Extra audio in/uit (andere programma's)</h3>
              <AudioBridge />
              <h3>RADE-microfoon</h3>
              <RadeMicSettings />
            </div>
          </div>
        ) : tab === "dsp" ? (
          <DspPanel />
        ) : tab === "hardware" ? (
          <HardwarePanel />
        ) : tab === "cw" ? (
          <CwSettingsPanel />
        ) : tab === "dvk" ? (
          <div className="panel-body">
            <h3>Spraakgeheugen (DVK)</h3>
            <DvkEditor />
          </div>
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
            <h3>MIDI</h3>
            <MidiSettings />
          </div>
        )}
      </div>
    </div>
  );
}
