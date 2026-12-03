import { useEffect, useState } from "react";
import { AgcControls } from "./Agc";
import { AudioPanel } from "./Audio";
import { DspControls, NotchList } from "./Dsp";
import { HardwarePanel } from "./Hardware";
import { MidiSettings } from "./MidiSettings";
import { Placeholder } from "./Placeholder";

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
    </div>
  );
}

const TABS = [
  { id: "audio", title: "Audio" },
  { id: "dsp", title: "DSP" },
  { id: "hardware", title: "Hardware" },
  { id: "memory", title: "Geheugen" },
  { id: "midi", title: "MIDI" },
] as const;
type TabId = (typeof TABS)[number]["id"];
export const SETTINGS_TABS: readonly string[] = TABS.map((t) => t.id);
/** Laat het Instellingen-venster een tabblad tonen (vanuit de menubalk in hetzelfde venster). */
export const showSettingsTab = (id: string) => window.dispatchEvent(new CustomEvent("settings-tab", { detail: id }));
const TAB_KEY = "boltstation.settingsTab";

function initialTab(): TabId {
  const q = new URLSearchParams(location.search).get("tab");
  const saved = q ?? localStorage.getItem(TAB_KEY);
  return (TABS.find((t) => t.id === saved)?.id ?? "audio") as TabId;
}

/** Instellingen: alles in één venster, met tabbladen links. */
export function SettingsPanel() {
  const [tab, setTab] = useState<TabId>(initialTab);
  const choose = (t: TabId) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* niet erg */
    }
  };
  useEffect(() => {
    const h = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (SETTINGS_TABS.includes(id)) choose(id as TabId);
    };
    window.addEventListener("settings-tab", h);
    return () => window.removeEventListener("settings-tab", h);
  }, []);
  return (
    <div className="settings">
      <nav className="settings-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "on" : "ghost"} onClick={() => choose(t.id)}>
            {t.title}
          </button>
        ))}
      </nav>
      <div className="settings-content">
        {tab === "audio" ? (
          <AudioPanel />
        ) : tab === "dsp" ? (
          <DspPanel />
        ) : tab === "hardware" ? (
          <HardwarePanel />
        ) : tab === "memory" ? (
          <Placeholder panel="memory" />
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
