import { BandPlanPanel } from "./BandPlan";
import { FreqCalPanel } from "./FreqCal";
import { IoBoardPanel } from "./IoBoard";
import { PcClockPanel } from "./PcClock";
import { useEffect, useRef, useState } from "react";
import type { PaBand, PaSettings, PaThermal, SupplyVolts } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import { Slider } from "../ui/Slider";

import { T } from "../i18n";
// Hardware-instellingen voor de Hermes-Lite 2:
//   ontvangst (LNA-versterking, auto-ATT), zenden (drive-max, tune-vermogen),
//   per band uitgangsvermogen + open-collector-uitgangen (filterbord/versterker),
//   Band Volts, user-GPIO en status (voedingsspanning, PA-temperatuur).

const HL2_GAIN_TOP = 19; // HL2: versterking = 19 − attenDb (engine: atten 0…31)
const OC_PINS = [1, 2, 3, 4, 5, 6, 7];

function OcBits({ value, auto, disabled, onChange, title }: { value: number; auto?: number; disabled?: boolean; onChange: (v: number) => void; title: string }) {
  return (
    <span className="oc-bits" title={title}>
      {OC_PINS.map((p) => {
        const bit = 1 << (p - 1);
        const isAuto = !!auto && (auto & bit) !== 0;
        return (
          <input
            key={p}
            type="checkbox"
            disabled={disabled}
            className={isAuto ? "oc-auto" : ""}
            title={T("pin {0}{1}", p, isAuto ? T(" (automatisch door het N2ADR-filterbord)") : "")}
            checked={(value & bit) !== 0}
            onChange={(e) => onChange(e.target.checked ? value | bit : value & ~bit)}
          />
        );
      })}
    </span>
  );
}

export function HardwarePanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";

  const [pa, setPa] = useState<PaSettings | null>(null);
  const [paMsg, setPaMsg] = useState<string>("");
  const [bandVolts, setBandVolts] = useState<boolean | null>(null);
  const [gpio, setGpio] = useState<{ supported: boolean; bits: number } | null>(null);
  const [volts, setVolts] = useState<SupplyVolts | null>(null);
  const [thermal, setThermal] = useState<PaThermal | null>(null);
  const saveTimer = useRef<number>(0);

  // Eenmalig laden (en opnieuw na verbinden)
  useEffect(() => {
    engine.getPaSettings().then(setPa).catch((e) => setPaMsg(String(e.message ?? e)));
    engine.getHl2Options().then((o) => setBandVolts(o.bandVolts)).catch(() => setBandVolts(null));
    engine.getHl2Gpio().then(setGpio).catch(() => setGpio(null));
  }, [engine, off]);

  // Status elke 2 s
  useEffect(() => {
    const tick = () => {
      engine.getSupplyVolts().then(setVolts).catch(() => setVolts(null));
      engine.getPaThermal().then(setThermal).catch(() => setThermal(null));
    };
    tick();
    const t = window.setInterval(tick, 2000);
    return () => window.clearInterval(t);
  }, [engine]);

  // PA-tabel: lokaal direct bijwerken, 400 ms na de laatste wijziging naar de engine
  const editPa = (next: PaSettings) => {
    setPa(next);
    setPaMsg("…");
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      engine
        .setPaSettings(next)
        .then((r) => {
          setPa(r);
          setPaMsg(T("opgeslagen"));
        })
        .catch((e) => setPaMsg(T("niet opgeslagen: ") + (e.message ?? e)));
    }, 400);
  };
  const editBand = (i: number, patch: Partial<PaBand>) =>
    pa && editPa({ ...pa, bands: pa.bands.map((b, k) => (k === i ? { ...b, ...patch } : b)) });

  const [armReset, setArmReset] = useState(false);
  const resetPa = async () => {
    if (!armReset) {
      setArmReset(true); // tweede klik bevestigt
      window.setTimeout(() => setArmReset(false), 4000);
      return;
    }
    setArmReset(false);
    try {
      editPa(await engine.getPaDefaults());
    } catch (e) {
      setPaMsg(String((e as Error).message ?? e));
    }
  };

  const atten = state?.attenDb ?? 0;
  const tempWarn = thermal?.tempC != null && thermal.tempC >= thermal.warningTempC;

  return (
    <div className="panel-body hw">
      <h3>{T("Status")}</h3>
      <div className="row wrap hw-status">
        <span>
          <span className="dim">{T("voeding")}{" "}</span>
          <span className="mono">{volts?.available && volts.volts != null ? `${volts.volts.toFixed(1)} V` : "—"}</span>
        </span>
        <span className={tempWarn ? "warn" : ""}>
          <span className="dim">{T("PA-temperatuur")}{" "}</span>
          <span className="mono">{thermal?.temperatureAvailable && thermal.tempC != null ? `${thermal.tempC.toFixed(0)} °C` : "—"}</span>
        </span>
        <span className={state?.adcOverloadWarning ? "warn" : "dim"}>{state?.adcOverloadWarning ? T("ADC overstuurd!") : T("ADC ok")}</span>
      </div>

      <h3>{T("Ontvangst")}</h3>
      <div className="agc-custom">
        <div className="row">
          <Slider
            label={T("LNA")}
            min={-12}
            max={HL2_GAIN_TOP}
            value={HL2_GAIN_TOP - atten}
            reset={HL2_GAIN_TOP}
            disabled={off}
            format={(v) => `${v > 0 ? "+" : ""}${v} dB`}
            title={T("Versterking van de HL2-ontvanger (AD9866). Lager bij sterke signalen of overstuurde ADC. Dubbelklik = +19 dB")}
            onChange={(v) => engine.setAtten(HL2_GAIN_TOP - v)}
          />
          <button
            disabled={off}
            className={state?.autoAttEnabled ? "on" : ""}
            title={T("Verlaagt de versterking automatisch als de ADC overstuurd raakt, en zet hem daarna terug")}
            onClick={() => engine.setAutoAtt(!state?.autoAttEnabled)}
          >
            {T("auto")}
          </button>
          {!!state?.attOffsetDb && <span className="dim small">{T("auto −")}{state.attOffsetDb} dB</span>}
        </div>
      </div>

      <h3>{T("Zenden")}</h3>
      <div className="agc-custom">
        <Slider
          label={T("drive max")}
          min={1}
          max={100}
          value={state?.driveMaxPct ?? 100}
          reset={100}
          disabled={off}
          format={(v) => `${v} %`}
          title={T("Bovengrens van de drive-schuif. Beschermt een eindtrap of filter. Dubbelklik = 100 %")}
          onChange={(v) => engine.setDriveMax(v)}
        />
        <Slider
          label={T("tune-vermogen")}
          min={0}
          max={100}
          value={state?.tunePct ?? 10}
          reset={10}
          disabled={off}
          format={(v) => `${v} %`}
          title={T("Drive tijdens TUNE. Dubbelklik = 10 %")}
          onChange={(v) => engine.setTuneDrive(v)}
        />
        {pa && (
          <label className="row" title={T("Uit = de HL2 stuurt geen vermogen naar de PA (alleen laag niveau op de uitgang)")}>
            <input type="checkbox" checked={pa.global.paEnabled} onChange={(e) => editPa({ ...pa, global: { ...pa.global, paEnabled: e.target.checked } })} />
            {T("PA ingeschakeld")}
          </label>
        )}
      </div>

      <h3>{T("HL2-opties")}</h3>
      <div className="agc-custom">
        {bandVolts != null && (
          <label className="row" title={T("Bandspanning (PWM) op de FAN-connector, zodat een externe versterker (bv. Xiegu XPA125B) automatisch van band wisselt")}>
            <input
              type="checkbox"
              checked={bandVolts}
              onChange={(e) => engine.setHl2Options(e.target.checked).then((o) => setBandVolts(o.bandVolts)).catch((er) => setPaMsg(er.message))}
            />
            {T("Band Volts op de FAN-connector")}
          </label>
        )}
        {gpio?.supported ? (
          <div className="row" title={T("User-GPIO op de I/O-connector van de HL2 (vier digitale uitgangen)")}>
            <span className="dim">{T("user-GPIO")}</span>
            {[0, 1, 2, 3].map((b) => (
              <label key={b} className="row">
                <input
                  type="checkbox"
                  checked={(gpio.bits & (1 << b)) !== 0}
                  onChange={(e) => {
                    const bits = e.target.checked ? gpio.bits | (1 << b) : gpio.bits & ~(1 << b);
                    engine.setHl2Gpio(bits).then(setGpio).catch((er) => setPaMsg(er.message));
                  }}
                />
                {b + 1}
              </label>
            ))}
          </div>
        ) : (
          <p className="dim small">{T("User-GPIO: alleen beschikbaar als de HL2 verbonden is.")}</p>
        )}
      </div>

      <h3>
        {T("Per band")}{" "}<span className="dim small">{paMsg}</span>
      </h3>
      <p className="dim small">
        {T("Uitgang = vermogen op die band in % (HL2). OC = open-collector-uitgangen pin 1…7 tijdens ontvangen en zenden, voor een filterbord of versterker. Omrande vakjes zet het N2ADR-filterbord al automatisch.")}
      </p>
      {pa ? (
        <>
          <table className="hw-bands">
            <thead>
              <tr>
                <th>{T("band")}</th>
                <th>{T("uitgang")}</th>
                <th>{T("PA uit")}</th>
                <th>{T("OC ontvangen 1…7")}</th>
                <th>{T("OC zenden 1…7")}</th>
              </tr>
            </thead>
            <tbody>
              {pa.bands.map((b, i) =>
                b.band.startsWith("xvtr") ? null : (
                  <tr key={b.band}>
                    <td>{b.band}</td>
                    <td>
                      <Slider
                        min={0}
                        max={100}
                        value={Math.round(b.paGainDb)}
                        format={(v) => `${v} %`}
                        title={T("Uitgangsvermogen op deze band (HL2: % van maximaal). Muiswiel = 1 %")}
                        onChange={(v) => editBand(i, { paGainDb: v })}
                      />
                    </td>
                    <td>
                      <input type="checkbox" checked={b.disablePa} title={T("PA uitschakelen op deze band")} onChange={(e) => editBand(i, { disablePa: e.target.checked })} />
                    </td>
                    <td>
                      <OcBits value={b.ocRx} auto={b.autoOcMask} title={T("OC-uitgangen tijdens ontvangen")} onChange={(v) => editBand(i, { ocRx: v })} />
                    </td>
                    <td>
                      <OcBits value={b.ocTx} auto={b.autoOcMask} title={T("OC-uitgangen tijdens zenden")} onChange={(v) => editBand(i, { ocTx: v })} />
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
          <div className="row">
            <button className={armReset ? "warn" : ""} onClick={resetPa} title={T("Alle instellingen per band terugzetten naar de standaard voor de HL2")}>
              {armReset ? T("klik nogmaals om te bevestigen") : T("standaardwaarden")}
            </button>
          </div>
        </>
      ) : (
        <p className="dim small">{T("PA-instellingen laden…")}</p>
      )}

      <h3>{T("Bandplan (zendcontrole)")}</h3>
      <BandPlanPanel />
      <h3>{T("Frequentiekalibratie")}</h3>
      <FreqCalPanel />
      <h3>{T("HL2 IO-board")}</h3>
      <IoBoardPanel />
      <h3>{T("Pc-klok")}</h3>
      <PcClockPanel />
    </div>
  );
}
