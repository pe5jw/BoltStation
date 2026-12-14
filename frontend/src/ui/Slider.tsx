import { useEffect, useRef, useState } from "react";

import { T } from "../i18n";
// Eén schuif voor de hele app:
//  - muiswiel boven de schuif = één stap (Shift = 10 stappen); Ctrl+wiel blijft venster-zoom
//  - dubbelklik = terug naar de standaardwaarde (als die er is)
//  - tijdens slepen/draaien wordt hooguit elke 40 ms naar de engine gestuurd

export interface SliderProps {
  label?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** waarde bij dubbelklik */
  reset?: number;
  disabled?: boolean;
  /** tekst achter de schuif; standaard het getal */
  format?: (v: number) => string;
  /** stuurt de nieuwe waarde (al afgerond en begrensd) */
  onChange: (v: number) => void;
  title?: string;
  warnAbove?: number;
  width?: string;
  /** staand (voor equalizers) */
  vertical?: boolean;
}

const SEND_INTERVAL_MS = 40;

export function Slider({
  label, value, min, max, step = 1, reset, disabled, format, onChange, title, warnAbove, width, vertical,
}: SliderProps) {
  // Eigen waarde zodat de schuif direct reageert, ook als de engine later antwoordt.
  const [local, setLocal] = useState(value);
  const dragging = useRef(false);
  const lastSent = useRef(0);
  const pending = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!dragging.current && pending.current === null) setLocal(value);
  }, [value]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const clamp = (v: number) => {
    const snapped = Math.round((v - min) / step) * step + min;
    return Math.min(max, Math.max(min, Number(snapped.toFixed(6))));
  };

  const send = (v: number) => {
    const now = Date.now();
    pending.current = v;
    const flush = () => {
      if (pending.current === null) return;
      lastSent.current = Date.now();
      const x = pending.current;
      pending.current = null;
      onChange(x);
    };
    window.clearTimeout(timer.current);
    if (now - lastSent.current >= SEND_INTERVAL_MS) flush();
    else timer.current = window.setTimeout(flush, SEND_INTERVAL_MS - (now - lastSent.current));
  };

  const set = (v: number) => {
    const c = clamp(v);
    if (c === local) return;
    setLocal(c);
    send(c);
  };

  return (
    <label
      className={`slider ${vertical ? "vertical" : ""} ${disabled ? "disabled" : ""}`}
      title={title ?? T("Muiswiel = stap, Shift+wiel = 10 stappen") + (reset !== undefined ? T(", dubbelklik = standaard") : "")}
      onWheel={(e) => {
        if (disabled || e.ctrlKey) return; // Ctrl+wiel = venster-zoom
        e.stopPropagation();
        const n = e.shiftKey ? 10 : 1;
        set(local + (e.deltaY < 0 || e.deltaX < 0 ? n : -n) * step);
      }}
    >
      {label && <span className="slider-label">{label}</span>}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={local}
        disabled={disabled}
        style={width ? { width } : undefined}
        onPointerDown={() => (dragging.current = true)}
        onPointerUp={() => (dragging.current = false)}
        onChange={(e) => set(+e.target.value)}
        onDoubleClick={() => reset !== undefined && set(reset)}
      />
      <span className={`slider-value mono ${warnAbove !== undefined && local > warnAbove ? "warn" : ""}`}>
        {format ? format(local) : local}
      </span>
    </label>
  );
}
