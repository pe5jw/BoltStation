// Bandmap: de DX-spots (BoltCluster, een logger via TCI) op een verticale frequentieschaal,
// zoals de bandmap van N1MM/Not1MM. Laag bovenaan, hoog onderaan. De VFO en de doorlaatband
// staan erbij; klik op een spot = afstemmen (en clicked_on_spot naar de TCI-programma's),
// klik op de schaal = daarheen afstemmen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { passbandHz, type SpotInfo } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import { clickSpot, setSpotsEnabled, spotTitle, useSpots, useSpotsEnabled } from "../engine/spots";
import { BANDS, type Band } from "../engine/tuning";
import { T } from "../i18n";

const ZOOM_KEY = "boltstation.bandmapZoom";
const BAND_KEY = "boltstation.bandmapBand";
const FOLLOW_KEY = "boltstation.bandmapFollow";
/** Hz per pixel; kleiner = verder ingezoomd. */
const ZOOMS = [10, 20, 50, 100, 200, 500];
const ROW = 18; // hoogte van een spotregel (px)
const PAD = 12; // ruimte boven en onder de band (px)

const bandOf = (hz: number): Band | undefined => BANDS.find((b) => hz >= b.low && hz <= b.high);

/** Schaalstreepjes: grote stap met label, kleine stap zonder. */
function tickSteps(hzPerPx: number): [number, number] {
  const major = [1_000, 2_000, 5_000, 10_000, 25_000, 50_000, 100_000].find((s) => s / hzPerPx >= 60) ?? 100_000;
  const minor = major / (String(major)[0] === "2" && major !== 25_000 ? 4 : 5);
  return [major, minor];
}

/** Labels onder elkaar zonder overlap; elk label zo dicht mogelijk bij zijn frequentie. */
function layout(spots: SpotInfo[], yOf: (hz: number) => number) {
  const sorted = [...spots].sort((a, b) => a.freqHz - b.freqHz);
  const out = sorted.map((sp) => ({ sp, y: yOf(sp.freqHz), ly: yOf(sp.freqHz) - ROW / 2 }));
  // naar beneden duwen bij overlap
  for (let i = 1; i < out.length; i++) out[i].ly = Math.max(out[i].ly, out[i - 1].ly + ROW);
  return out;
}

const fmtKhz = (hz: number) => (hz / 1000).toFixed(1);
const ageText = (s: number) => (s < 60 ? T("{0} s", Math.floor(s)) : T("{0} min", Math.floor(s / 60)));

export function BandmapPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const on = useSpotsEnabled();
  const { spots, hasSpots } = useSpots(engine, on);

  const [zoom, setZoom] = useState(() => {
    const z = Number(localStorage.getItem(ZOOM_KEY));
    return ZOOMS.includes(z) ? z : 50;
  });
  const [bandSel, setBandSel] = useState(() => localStorage.getItem(BAND_KEY) ?? "radio");
  const [follow, setFollow] = useState(() => localStorage.getItem(FOLLOW_KEY) !== "0");
  useEffect(() => localStorage.setItem(ZOOM_KEY, String(zoom)), [zoom]);
  useEffect(() => localStorage.setItem(BAND_KEY, bandSel), [bandSel]);
  useEffect(() => localStorage.setItem(FOLLOW_KEY, follow ? "1" : "0"), [follow]);

  const vfo = state?.vfoHz ?? 0;
  const radioBand = bandOf(vfo);
  const band = bandSel === "radio" ? radioBand : BANDS.find((b) => b.name === bandSel);

  const perBand = useMemo(() => {
    const m = new Map<string, number>();
    for (const sp of spots) {
      const b = bandOf(sp.freqHz);
      if (b) m.set(b.name, (m.get(b.name) ?? 0) + 1);
    }
    return m;
  }, [spots]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const height = band ? Math.ceil((band.high - band.low) / zoom) + 2 * PAD : 0;
  const yOf = (hz: number) => (band ? PAD + (hz - band.low) / zoom : 0);
  const hzOf = (y: number) => (band ? band.low + (y - PAD) * zoom : 0);

  const inBand = useMemo(() => (band ? spots.filter((sp) => sp.freqHz >= band.low && sp.freqHz <= band.high) : []), [spots, band]);
  const placed = useMemo(() => layout(inBand, yOf), [inBand, band, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  // VFO in beeld houden (alleen als hij op deze band staat)
  const vfoY = band && vfo >= band.low && vfo <= band.high ? yOf(vfo) : null;
  const lastKey = useRef("");
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || vfoY == null || !follow) return;
    const margin = el.clientHeight * 0.2;
    const top = el.scrollTop;
    // bij een andere band of zoom: centreren; anders pas schuiven als de VFO bijna uit beeld is
    const key = (band?.name ?? "") + zoom;
    if (lastKey.current !== key || vfoY < top + margin || vfoY > top + el.clientHeight - margin) {
      el.scrollTop = vfoY - el.clientHeight / 2;
      lastKey.current = key;
    }
  }, [vfoY, follow, band?.name, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  const pb = state && vfoY != null ? passbandHz(state) : null;
  const [major, minor] = tickSteps(zoom);
  const ticks: { hz: number; major: boolean }[] = [];
  if (band) {
    for (let hz = Math.ceil(band.low / minor) * minor; hz <= band.high; hz += minor) ticks.push({ hz, major: hz % major === 0 });
  }

  const zoomBy = (dir: 1 | -1) => {
    const i = ZOOMS.indexOf(zoom);
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, i + dir))];
    if (next === zoom) return;
    // midden van het beeld vasthouden
    const el = scrollRef.current;
    const midHz = el ? hzOf(el.scrollTop + el.clientHeight / 2) : null;
    setZoom(next);
    if (el && midHz != null && band) {
      requestAnimationFrame(() => {
        el.scrollTop = PAD + (midHz - band.low) / next - el.clientHeight / 2;
      });
    }
  };

  return (
    <div className="bandmap">
      <div className="bandmap-bar row wrap">
        <select value={bandSel} onChange={(e) => setBandSel(e.target.value)} title={T("Welke band de bandmap toont")}>
          <option value="radio">
            {T("band van de radio")}
            {radioBand ? ` (${radioBand.name} m)` : ""}
          </option>
          {BANDS.map((b) => (
            <option key={b.name} value={b.name}>
              {b.name} m{perBand.get(b.name) ? ` · ${perBand.get(b.name)}` : ""}
            </option>
          ))}
        </select>
        <button onClick={() => zoomBy(-1)} disabled={zoom === ZOOMS[0]} title={T("Inzoomen")}>
          +
        </button>
        <button onClick={() => zoomBy(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} title={T("Uitzoomen")}>
          −
        </button>
        <label className="small" title={T("De VFO in beeld houden")}>
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> {T("volg VFO")}
        </label>
        <span className="spacer" />
        <span className="dim small">
          {on ? T("{0} spots op deze band, {1} totaal", inBand.length, spots.length) : ""}
        </span>
        <button className={on ? "on" : ""} onClick={() => setSpotsEnabled(!on)} title={T("TCI-spots aan/uit (ook in het spectrum)")}>
          {T("spots")}
        </button>
      </div>

      {!on ? (
        <div className="bandmap-empty dim">
          {T("TCI-spots staan uit.")}{" "}
          <button onClick={() => setSpotsEnabled(true)}>{T("aanzetten")}</button>
        </div>
      ) : !band ? (
        <div className="bandmap-empty dim">{T("De radio staat niet op een amateurband. Kies hierboven een band.")}</div>
      ) : (
        <div className="bandmap-scroll" ref={scrollRef}>
          <div className="bandmap-canvas" style={{ height }}>
            {/* doorlaatband en VFO */}
            {pb && (
              <div
                className="bandmap-pass"
                style={{ top: yOf(Math.min(pb.low, pb.high)), height: Math.max(2, Math.abs(pb.high - pb.low) / zoom) }}
              />
            )}
            {vfoY != null && (
              <div className="bandmap-vfo" style={{ top: vfoY }}>
                <span>{fmtKhz(vfo)}</span>
              </div>
            )}

            {/* schaal: klik = afstemmen */}
            <div
              className="bandmap-scale"
              title={T("Klik = afstemmen")}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const hz = Math.round(hzOf(e.clientY - r.top) / 100) * 100;
                if (band && hz >= band.low && hz <= band.high) void engine.setVfo(hz);
              }}
            >
              {ticks.map((t) => (
                <div key={t.hz} className={`bandmap-tick ${t.major ? "major" : ""}`} style={{ top: yOf(t.hz) }}>
                  {t.major && <span>{fmtKhz(t.hz)}</span>}
                </div>
              ))}
            </div>

            {/* verbindingslijntjes van de frequentie naar het label */}
            <svg className="bandmap-leaders" width="24" height={height}>
              {placed.map(({ sp, y, ly }) => (
                <line key={sp.call + sp.freqHz} x1={0} y1={y} x2={24} y2={ly + ROW / 2} stroke={sp.color} strokeWidth={1} />
              ))}
            </svg>

            {placed.map(({ sp, ly }) => {
              const near = Math.abs(sp.freqHz - vfo) < 200;
              return (
                <button
                  key={sp.call + sp.freqHz}
                  className={`bandmap-spot ${near ? "near" : ""} ${sp.ageS > 600 ? "old" : ""}`}
                  style={{ top: ly, borderLeftColor: sp.color }}
                  title={spotTitle(sp, T("{0} min geleden", Math.floor(sp.ageS / 60)))}
                  onClick={() => clickSpot(engine, sp)}
                >
                  <span className="bm-f">{fmtKhz(sp.freqHz)}</span>
                  <b style={{ color: sp.color }}>{sp.call}</b>
                  <span className="bm-m">{sp.mode.toUpperCase()}</span>
                  <span className="bm-a">{ageText(sp.ageS)}</span>
                  {sp.comment && <span className="bm-c">{sp.comment}</span>}
                </button>
              );
            })}
          </div>
          {inBand.length === 0 && (
            <div className="bandmap-note dim small">
              {hasSpots
                ? T("Geen spots op deze band.")
                : T("Nog geen spots. Start BoltCluster of een logger die spots via TCI stuurt.")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
