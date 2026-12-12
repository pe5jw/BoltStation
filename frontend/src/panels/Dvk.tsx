import { useEffect, useRef, useState } from "react";
import { DVK_SLOTS, dvkDelete, dvkImport, dvkLabels, dvkList, dvkLoad, dvkPlay, dvkRecStart, dvkRecStatus, dvkRecStop, dvkSave, dvkSetLabels } from "../engine/dvk";
import { useEngine, useSignal } from "../engine/hooks";
import { previewLocal, stopTxAudio, txPlaying } from "../engine/txaudio";

// Spraakgeheugen beheren: per F-toets opnemen (via de microfoon in Audio),
// een bestand inladen, beluisteren, uitzenden of wissen.

export const DVK_DEFAULT_LABELS: Record<number, string> = { 1: "CQ", 2: "uitwisseling", 3: "TU", 4: "mijn call", 5: "", 6: "AGN?", 7: "", 8: "" };

export function DvkEditor() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const playing = useSignal(txPlaying);
  const connected = state?.status === "Connected";
  const [have, setHave] = useState<Record<number, number>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [rec, setRec] = useState<{ slot: number; sec: number; peak: number } | null>(null);
  const recTimer = useRef(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileFor = useRef<number>(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const reload = () => {
    dvkList().then(setHave).catch((e) => setMsg({ ok: false, text: String(e) }));
    dvkLabels().then(setLabels).catch(() => {});
  };
  useEffect(reload, []);

  const label = (slot: number) => labels[slot] ?? DVK_DEFAULT_LABELS[slot] ?? "";
  const setLabel = (slot: number, v: string) => {
    const next = { ...labels, [slot]: v };
    setLabels(next);
    void dvkSetLabels(next);
  };

  // Klik = opname starten, nog eens klikken = stoppen en bewaren
  const record = async (slot: number) => {
    if (rec) {
      if (rec.slot !== slot) return;
      window.clearInterval(recTimer.current);
      try {
        const s = await dvkRecStop();
        await dvkSave(slot, s);
        setMsg({ ok: true, text: `F${slot} opgenomen (${(s.length / 48000).toFixed(1)} s).` });
        reload();
      } catch (e) {
        setMsg({ ok: false, text: String((e as Error).message ?? e) });
      } finally {
        setRec(null);
      }
      return;
    }
    try {
      const dev = await dvkRecStart(engine);
      setRec({ slot, sec: 0, peak: 0 });
      setMsg({ ok: true, text: `F${slot}: spreek nu… klik op ■ stop als je klaar bent. (${dev})` });
      recTimer.current = window.setInterval(() => {
        dvkRecStatus()
          .then((st) => setRec((r) => (r ? { ...r, sec: st.seconds, peak: Math.max(st.peak, r.peak * 0.7) } : r)))
          .catch(() => {});
      }, 100);
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message ?? e) });
    }
  };
  useEffect(() => () => window.clearInterval(recTimer.current), []);

  const preview = async (slot: number) => {
    const s = await dvkLoad(slot);
    if (s) void previewLocal(s);
  };

  return (
    <div className="dvk">
      <p className="dim small">
        Klik op ● opnemen, spreek je bericht in en klik op ■ stop. {"__TAURI_INTERNALS__" in window ? "De microfoon uit Audio wordt gebruikt" : "De microfoon van deze browser wordt gebruikt; de opname wordt op de pc met de radio bewaard"} (max. 60 s). Stilte aan begin en eind
        wordt weggeknipt en het niveau gelijkgetrokken.
      </p>
      {rec && (
        <div className="row dvk-meter">
          <span className="warn mono">● F{rec.slot} {rec.sec.toFixed(1)} s</span>
          <div className="lvl">
            <div style={{ width: `${Math.min(100, rec.peak * 100)}%`, background: rec.peak > 0.95 ? "#ff6b4a" : undefined }} />
          </div>
          <span className="dim small">{rec.peak > 0.95 ? "te hard" : rec.peak < 0.05 ? "te zacht?" : ""}</span>
        </div>
      )}
      <table className="dvk-table">
        <tbody>
          {DVK_SLOTS.map((slot) => (
            <tr key={slot}>
              <td className="dim">F{slot}</td>
              <td>
                <input className="dvk-label" value={label(slot)} placeholder="naam" onChange={(e) => setLabel(slot, e.target.value)} />
              </td>
              <td className="dim small mono">{have[slot] ? `${(Math.max(0, have[slot] - 44) / 96000).toFixed(1)} s` : "leeg"}</td>
              <td className="dvk-actions">
                <button
                  className={rec?.slot === slot ? "warn" : ""}
                  disabled={(!!rec && rec.slot !== slot) || !!playing}
                  onClick={() => void record(slot)}
                  title="Klik = opname starten, nog eens = stoppen (zender blijft uit)"
                >
                  {rec?.slot === slot ? "■ stop" : "● opnemen"}
                </button>
                <button
                  className="ghost"
                  disabled={!!rec}
                  onClick={() => {
                    fileFor.current = slot;
                    fileInput.current?.click();
                  }}
                  title="WAV- of MP3-bestand inladen"
                >
                  bestand…
                </button>
                <button className="ghost" disabled={!have[slot]} onClick={() => void preview(slot)} title="Beluisteren op de pc (niet uitzenden)">
                  ▶ luister
                </button>
                <button
                  className={playing?.label === `F${slot}` ? "warn" : ""}
                  disabled={!have[slot] || !connected || !!rec}
                  onClick={() => (playing ? stopTxAudio() : void dvkPlay(engine, slot))}
                  title="Uitzenden (zender gaat aan)"
                >
                  {playing?.label === `F${slot}` ? "■ stop" : "zend"}
                </button>
                <button
                  className="ghost"
                  disabled={!have[slot]}
                  onClick={() => void dvkDelete(slot).then(reload)}
                  title="Opname wissen"
                >
                  wis
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <input
        ref={fileInput}
        type="file"
        accept="audio/*,.wav,.mp3"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const slot = fileFor.current;
          dvkImport(slot, f)
            .then((s) => {
              setMsg({ ok: true, text: `F${slot}: ${f.name} ingeladen (${(s.length / 48000).toFixed(1)} s).` });
              reload();
            })
            .catch((er) => setMsg({ ok: false, text: (er as Error).message }));
        }}
      />
      {msg && <p className={msg.ok ? "ok small" : "error small"}>{msg.text}</p>}
    </div>
  );
}
