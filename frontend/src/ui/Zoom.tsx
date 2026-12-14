import { useEffect, useRef, useState, type ReactNode } from "react";

import { T } from "../i18n";
// Schaal binnen een venster.
//  - Auto: de basis-lettergrootte volgt de venstergrootte, dus alles (tekst,
//    knoppen, meters) groeit en krimpt mee als je het venster sleept.
//  - Handmatig: Ctrl + muiswiel, Ctrl +/−, Ctrl 0 = reset. Per venster onthouden.
// Alle maten in de UI zijn in em, dus één font-size stuurt de hele layout.

const KEY = (panel: string) => `boltstation.zoom.${panel}`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function Zoom({ panel, base, children }: { panel: string; base: [number, number]; children: ReactNode }) {
  const [factor, setFactor] = useState(() => {
    try {
      return Number(localStorage.getItem(KEY(panel))) || 1;
    } catch {
      return 1;
    }
  });
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(KEY(panel), String(factor));
    } catch {
      /* geen opslag beschikbaar */
    }
  }, [panel, factor]);

  useEffect(() => {
    const step = (d: number) => setFactor((f) => clamp(Math.round((f + d) * 20) / 20, 0.5, 3));
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      step(e.deltaY < 0 ? 0.05 : -0.05);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey) return;
      if (e.key === "+" || e.key === "=") step(0.1);
      else if (e.key === "-") step(-0.1);
      else if (e.key === "0") setFactor(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // base = ontwerpmaat van het venster; 16px bij die maat.
  const auto = Math.min(size.w / base[0], size.h / base[1]);
  const fontPx = clamp(16 * auto * factor, 8, 48);

  return (
    <div ref={ref} className="zoom-root" style={{ fontSize: `${fontPx}px` }}>
      {children}
      <div className="zoom-badge" title={T("Ctrl + muiswiel / Ctrl +/− / Ctrl 0")}>
        {Math.round(factor * 100)}%
      </div>
    </div>
  );
}
