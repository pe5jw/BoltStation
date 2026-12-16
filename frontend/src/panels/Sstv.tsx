import { useEffect, useRef, useState } from "react";
import { isTauri } from "../engine/client";
import { getDxCall } from "../engine/cw";
import { dialFor, selectDigSub, sstvSide } from "../engine/digmode";
import { useEngine, useSignal, useStation } from "../engine/hooks";
import { expandStation } from "../engine/station";
import { sendSstv, SSTV_MODES, SstvDecoder, sstvMode, type SstvModeId, sstvSeconds, type SstvStatus } from "../engine/sstv";
import { stopTxAudio, txFailure, txPlaying } from "../engine/txaudio";
import { T } from "../i18n";
import { StationHint } from "./Station";

// SSTV: beelden ontvangen (VIS-herkenning, scheefheid automatisch rechtgezet)
// en zenden (plaatje kiezen, tekst erop). Ontvangen beelden komen in data/sstv.

interface Received {
  url: string;
  mode: string;
  when: string;
  complete: boolean;
  file?: string;
}

const TX_KEY = "boltstation.sstvTx";
interface TxSettings {
  mode: SstvModeId;
  top: string;
  bottom: string;
}
const DEFAULT_TX: TxSettings = { mode: "M1", top: "{CALL} de {MYCALL}", bottom: "RSV 595 · {LOC}" };
const loadTx = (): TxSettings => {
  try {
    return { ...DEFAULT_TX, ...JSON.parse(localStorage.getItem(TX_KEY) ?? "{}") };
  } catch {
    return DEFAULT_TX;
  }
};

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

async function savePng(canvas: HTMLCanvasElement, name: string): Promise<string | undefined> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) return undefined;
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string>("sstv_save", new Uint8Array(await blob.arrayBuffer()), { headers: { name } });
  }
  return undefined;
}

function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}

export function SstvPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const playing = useSignal(txPlaying);
  const st = useStation();
  const connected = state?.status === "Connected";
  const [status, setStatus] = useState<SstvStatus>({ state: "wacht", mode: null, line: 0, slantPpm: 0 });
  const [rxOn, setRxOn] = useState(true);
  const [manual, setManual] = useState<SstvModeId>("M1");
  const [received, setReceived] = useState<Received[]>([]);
  const [big, setBig] = useState<Received | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const rxCanvas = useRef<HTMLCanvasElement>(null);
  const decRef = useRef<SstvDecoder | null>(null);

  // ── ontvangen ──
  useEffect(() => {
    if (!rxOn) return;
    const dec = new SstvDecoder();
    decRef.current = dec;
    let raf = 0;
    const draw = () => {
      raf = 0;
      const cv = rxCanvas.current;
      if (!cv || !dec.image) return;
      if (cv.width !== dec.image.width || cv.height !== dec.image.height) {
        cv.width = dec.image.width;
        cv.height = dec.image.height;
      }
      cv.getContext("2d")?.putImageData(dec.image, 0, 0);
    };
    dec.onStart = () => {
      setStatus({ ...dec.status });
      draw();
    };
    dec.onUpdate = () => {
      setStatus({ ...dec.status });
      if (!raf) raf = requestAnimationFrame(draw);
    };
    dec.onDone = (img, m, complete) => {
      setStatus({ ...dec.status });
      const cv = document.createElement("canvas");
      cv.width = img.width;
      cv.height = img.height;
      cv.getContext("2d")!.putImageData(img, 0, 0);
      const cur = rxCanvas.current;
      if (cur) {
        cur.width = img.width;
        cur.height = img.height;
        cur.getContext("2d")?.putImageData(img, 0, 0);
      }
      const name = `sstv-${stamp()}-${m.id}.png`;
      const item: Received = { url: cv.toDataURL("image/png"), mode: m.name, when: new Date().toLocaleTimeString(), complete };
      setReceived((r) => [item, ...r].slice(0, 16));
      void savePng(cv, name)
        .then((file) => file && setReceived((r) => r.map((x) => (x === item ? { ...x, file } : x))))
        .catch((e) => setNote(String((e as Error).message ?? e)));
    };
    const off = engine.onRxAudio((samples, rate) => {
      if (txPlaying.get()) return; // eigen uitzending niet ontvangen
      if (rate === 48000) dec.process(samples);
    });
    return () => {
      off();
      if (raf) cancelAnimationFrame(raf);
      decRef.current = null;
    };
  }, [engine, rxOn]);

  // ── zenden ──
  const [tx, setTx] = useState<TxSettings>(loadTx);
  const [src, setSrc] = useState<HTMLImageElement | null>(null);
  const txCanvas = useRef<HTMLCanvasElement>(null);
  const setTxSaved = (p: Partial<TxSettings>) => {
    const n = { ...tx, ...p };
    setTx(n);
    localStorage.setItem(TX_KEY, JSON.stringify(n));
  };
  const txMode = sstvMode(tx.mode);
  const expand = (t: string) => expandStation(t, st, getDxCall()).replace(/\s+/g, " ").trim();
  const top = expand(tx.top);
  const bottom = expand(tx.bottom);

  // voorbeeld van het te zenden beeld (op de resolutie van de mode)
  useEffect(() => {
    const cv = txCanvas.current;
    if (!cv) return;
    const W = txMode.width;
    const H = txMode.height;
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext("2d")!;
    if (src) {
      // vullend schalen en bijsnijden
      const s = Math.max(W / src.naturalWidth, H / src.naturalHeight);
      const w = src.naturalWidth * s;
      const h = src.naturalHeight * s;
      ctx.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
    } else {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "#0b3d91");
      g.addColorStop(1, "#c2410c");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#facc15";
      ctx.font = `bold ${Math.round(H / 4)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(st.callsign || "BoltStation", W / 2, H / 2, W * 0.9);
    }
    const label = (text: string, y: number, base: CanvasTextBaseline) => {
      if (!text) return;
      ctx.font = `bold ${Math.round(H / 9)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = base;
      ctx.lineWidth = Math.max(2, H / 80);
      ctx.strokeStyle = "#000";
      ctx.fillStyle = "#fff";
      ctx.strokeText(text, W / 2, y, W * 0.95);
      ctx.fillText(text, W / 2, y, W * 0.95);
    };
    label(top, H * 0.03, "top");
    label(bottom, H * 0.97, "bottom");
  }, [src, txMode, top, bottom, st.callsign]);

  const pick = (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setSrc(img);
    img.src = url;
  };
  const useReceived = (r: Received) => {
    const img = new Image();
    img.onload = () => setSrc(img);
    img.src = r.url;
  };

  const send = async () => {
    const cv = txCanvas.current;
    if (!cv || !connected) return;
    const data = cv.getContext("2d")!.getImageData(0, 0, cv.width, cv.height).data;
    setNote(null);
    const ok = await sendSstv(engine, txMode, data);
    const why = txFailure.get();
    if (!ok && why) setNote(T("Zenden mislukt: {0}", why));
  };

  // Esc = stop
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") stopTxAudio();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const mode = state?.mode;
  const okMode = mode === "DIGU" || mode === "DIGL" || mode === "USB" || mode === "LSB";
  const dial = state ? dialFor("sstv", state.vfoHz) : null;
  const m = status.mode;

  return (
    <div className="panel-body digital sstv">
      <div className="row wrap">
        <span className="on-label">{T("SSTV")}</span>
        <span className="dim small">
          {status.state === "ontvangt" && m
            ? T("ontvangt {0} · regel {1} van {2}", m.name, status.line, m.lines)
            : T("wacht op een beeld (VIS)")}
          {status.state === "ontvangt" && status.slantPpm !== 0 ? T(" · scheefheid {0} ppm rechtgezet", status.slantPpm) : ""}
        </span>
        <span className="spacer" />
        <StationHint />
      </div>

      {connected && !okMode && (
        <div className="row warn-row">
          <span className="warn">{T("De radio staat op {0}. SSTV gaat via DIGU of DIGL (of USB/LSB).", mode ?? "?")}</span>
          <button onClick={() => void selectDigSub(engine, sstvSide(state!.vfoHz), "sstv")}>{T("SSTV instellen")}</button>
        </div>
      )}
      {connected && okMode && dial && state && Math.abs(state.vfoHz - dial) > 5000 && (
        <div className="row warn-row">
          <span className="dim">{T("SSTV-frequentie op deze band: {0} MHz", (dial / 1e6).toFixed(3))}</span>
          <button className="ghost" onClick={() => void selectDigSub(engine, sstvSide(dial), "sstv")}>{T("erheen")}</button>
        </div>
      )}

      <div className="sstv-grid">
        <section>
          <h3>{T("Ontvangen")}</h3>
          <div className="sstv-screen">
            <canvas ref={rxCanvas} width={320} height={256} />
          </div>
          <div className="row wrap">
            <label className="row">
              <input type="checkbox" checked={rxOn} onChange={(e) => setRxOn(e.target.checked)} /> {T("ontvangen")}
            </label>
            <button className="ghost" disabled={status.state !== "ontvangt"} onClick={() => decRef.current?.stop()}>
              {T("stop beeld")}
            </button>
            <span className="sep" />
            <select value={manual} onChange={(e) => setManual(e.target.value as SstvModeId)} title={T("Mode voor handmatig starten (zonder VIS)")}>
              {SSTV_MODES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <button className="ghost" disabled={!rxOn} onClick={() => decRef.current?.startManual(sstvMode(manual))} title={T("Een beeld ontvangen dat al bezig is, of zonder VIS-kop")}>
              {T("nu starten")}
            </button>
            {isTauri() && (
              <button
                className="ghost"
                onClick={() =>
                  void import("@tauri-apps/api/core").then(({ invoke }) => invoke("sstv_open_dir").catch((e) => setNote(String(e))))
                }
                title={T("Ontvangen beelden staan in data/sstv")}
              >
                {T("map openen")}
              </button>
            )}
          </div>
          {received.length > 0 && (
            <div className="sstv-gallery">
              {received.map((r, i) => (
                <figure key={i} className={r.complete ? "" : "partial"}>
                  <img src={r.url} alt={r.mode} onClick={() => setBig(r)} title={T("Groot bekijken")} />
                  <figcaption>
                    {r.mode} · {r.when}
                    <span className="row">
                      <button className="ghost small" onClick={() => useReceived(r)} title={T("Dit beeld gebruiken om te zenden")}>
                        {T("terugsturen")}
                      </button>
                      {!r.file && (
                        <button className="ghost small" onClick={() => download(r.url, `sstv-${r.when.replace(/\D/g, "")}.png`)}>
                          {T("opslaan")}
                        </button>
                      )}
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </section>

        <section>
          <h3>{T("Zenden")}</h3>
          <div
            className="sstv-screen drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pick(e.dataTransfer.files[0]);
            }}
            title={T("Sleep een plaatje hierheen")}
          >
            <canvas ref={txCanvas} />
          </div>
          <div className="row wrap">
            <select value={tx.mode} onChange={(e) => setTxSaved({ mode: e.target.value as SstvModeId })}>
              {SSTV_MODES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({mmss(sstvSeconds(x))})
                </option>
              ))}
            </select>
            <label className="ghost-file">
              <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
              <span className="btnlike">{T("plaatje kiezen…")}</span>
            </label>
            {src && (
              <button className="ghost" onClick={() => setSrc(null)}>
                {T("standaard")}
              </button>
            )}
          </div>
          <label className="row sstv-text">
            <span className="dim">{T("boven")}</span>
            <input value={tx.top} onChange={(e) => setTxSaved({ top: e.target.value })} />
          </label>
          <label className="row sstv-text">
            <span className="dim">{T("onder")}</span>
            <input value={tx.bottom} onChange={(e) => setTxSaved({ bottom: e.target.value })} />
          </label>
          <div className="row">
            <button className="primary" disabled={!connected || !!playing} onClick={() => void send()}>
              {T("Zenden: {0} ({1})", txMode.name, mmss(sstvSeconds(txMode)))}
            </button>
            <button className="warn" disabled={!playing} onClick={() => stopTxAudio()} title={T("Stoppen (Esc)")}>
              {T("stop")}
            </button>
          </div>
          <p className="dim small">
            {T("{MYCALL} {NAME} {QTH} {LOC} komen uit Instellingen → Station, {CALL} is het tegenstation. SSTV zendt de hele tijd met vol vermogen: houd de drive laag genoeg voor je eindtrap.")}
          </p>
        </section>
      </div>
      {note && <div className="error">{note}</div>}

      {big && (
        <div className="sstv-big" onClick={() => setBig(null)}>
          <img src={big.url} alt={big.mode} />
        </div>
      )}
    </div>
  );
}
