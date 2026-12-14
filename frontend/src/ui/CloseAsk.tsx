import { T } from "../i18n";
// Vraag bij het sluiten van het TRX-venster (X): naar de tray of afsluiten.
// De desktop-app stuurt "close-ask"; het antwoord gaat terug met close_choice.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

function CloseAsk() {
  const [open, setOpen] = useState(false);
  const [remember, setRemember] = useState(false);
  useEffect(() => {
    let off: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("close-ask", () => {
        setRemember(false);
        setOpen(true);
      }).then((u) => (off = u)),
    );
    return () => off?.();
  }, []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") void choose("cancel");
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const choose = async (action: "tray" | "quit" | "cancel") => {
    setOpen(false);
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("close_choice", { action, remember: remember && action !== "cancel" }).catch(() => {});
  };
  if (!open) return null;
  return (
    <div className="modal" onClick={() => void choose("cancel")}>
      <div className="close-ask" onClick={(e) => e.stopPropagation()}>
        <h3>{T("BoltStation sluiten")}</h3>
        <p className="dim">
          {T("In de tray lopen de engine en de webtoegang door; je opent BoltStation weer via het tray-icoon.")}
        </p>
        <div className="row">
          <button autoFocus onClick={() => void choose("tray")}>
            {T("Naar de tray")}
          </button>
          <button onClick={() => void choose("quit")}>{T("Afsluiten")}</button>
          <button className="ghost" onClick={() => void choose("cancel")}>
            {T("Annuleren")}
          </button>
        </div>
        <label className="row small">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          {T("Keuze onthouden (aan te passen in Instellingen → Web)")}
        </label>
      </div>
    </div>
  );
}

export function installCloseAsk() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  const el = document.createElement("div");
  document.body.appendChild(el);
  createRoot(el).render(<CloseAsk />);
}
