import { useEffect, useRef, useState } from "react";
import { DVK_SLOTS, dvkDelete, dvkImport, dvkLabels, dvkList, dvkLoad, dvkPlay, dvkRecord, dvkSave, dvkSetLabels } from "../engine/dvk";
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
  const [len, setLen] = useState<3000 | 5000 | 10000>(5000);
  const [rec, setRec] = useState<{ slot: number; p: number } | null>(null);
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

  const record = async (slot: number) => {
    setMsg({ ok: true, text: `F${slot}: spreek nu… (${len / 1000} s)` });
    setRec({ slot, p: 0 });
    try {
      const s = await dvkRecord(engine, len, (p) => setRec({ slot, p }));
      await dvkSave(slot, s);
      setMsg({ ok: true, text: `F${slot} opgenomen (${(s.length / 48000).toFixed(1)} s).` });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setRec(null);
    }
  };

  const preview = async (slot: number) => {
    const s = await dvkLoad(slot);
    if (s) void previewLocal(s);
  };

  return (
    <div className="dvk">
      <div className="row wrap">
        <span className="dim">opnameduur</span>
        {([3000, 5000, 10000] as const).map((d) => (
          <button key={d} className={len === d ? "on" : "ghost"} onClick={() => setLen(d)}>
            {d / 1000} s
          </button>
        ))}
        <span className="dim small">Opnemen gaat via de microfoon uit Audio. Stilte aan begin en eind wordt weggeknipt en het niveau gelijkgetrokken.</span>
      </div>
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
                  disabled={!connected || !!rec || !!playing}
                  onClick={() => void record(slot)}
                  title="Opnemen met de microfoon (zender blijft uit)"
                >
                  {rec?.slot === slot ? `● ${Math.round(rec.p * 100)}%` : "● opnemen"}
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
