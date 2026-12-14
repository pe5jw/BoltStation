import { AGC_MODES, type AgcConfig, type AgcMode } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import { Slider } from "../ui/Slider";

import { T } from "../i18n";
// AGC-bediening. Compact (TRX-venster) of volledig (DSP-venster).
// Bereiken volgens de engine: AGC-T 30…120 dB (Fixed: −20…120), slope 0…20,
// decay/hang 1…5000 ms, hang-drempel 0…100 %.

// Waarden van de profielen (Thetis), getoond zolang er geen eigen waarde is.
const PRESET: Record<Exclude<AgcMode, "Fixed" | "Custom">, { decay: number; hang: number }> = {
  Long: { decay: 2000, hang: 2000 },
  Slow: { decay: 500, hang: 1000 },
  Med: { decay: 250, hang: 0 },
  Fast: { decay: 50, hang: 0 },
};

const DEFAULT_AGC: AgcConfig = { mode: "Med", slope: null, decayMs: null, hangMs: null, hangThreshold: null, fixedGainDb: null };

export function AgcControls({ full = false }: { full?: boolean }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const connected = state?.status === "Connected";
  const agc = state?.agc ?? DEFAULT_AGC;
  const fixed = agc.mode === "Fixed";
  const custom = agc.mode === "Custom";
  const preset = PRESET[agc.mode as keyof typeof PRESET] ?? PRESET.Med;

  const update = (patch: Partial<AgcConfig>) => engine.setAgc({ ...agc, ...patch });

  // Naar Custom: begin met de waarden van het huidige profiel, zodat er niets verspringt.
  const selectMode = (m: AgcMode) =>
    m === "Custom" && !custom
      ? update({
          mode: m,
          decayMs: agc.decayMs ?? preset.decay,
          hangMs: agc.hangMs ?? Math.max(10, preset.hang),
          hangThreshold: agc.hangThreshold ?? 0,
          slope: agc.slope ?? 0,
        })
      : update({ mode: m });

  return (
    <div className={full ? "agc-full" : "row wrap"}>
      <div className="row wrap">
        <span className="dim">{T("AGC")}</span>
        {AGC_MODES.map((m) => (
          <button key={m} disabled={!connected} className={agc.mode === m ? "on" : ""} onClick={() => selectMode(m)}>
            {m}
          </button>
        ))}
      </div>
      {fixed ? (
        <Slider
          label={T("versterking")}
          min={-20}
          max={120}
          value={agc.fixedGainDb ?? 20}
          reset={20}
          disabled={!connected}
          format={(v) => `${v} dB`}
          title={T("Vaste versterking (geen AGC). Muiswiel = 1 dB, dubbelklik = 20 dB")}
          onChange={(v) => update({ fixedGainDb: v })}
        />
      ) : (
        <div className="row">
          <Slider
            label={T("AGC-T")}
            min={30}
            max={120}
            value={state?.agcTopDb ?? 90}
            reset={90}
            disabled={!connected || state?.autoAgcEnabled}
            format={(v) => `${v} dB`}
            title={T("Maximale AGC-versterking. Hoger = zwakke signalen luider (en meer ruis). Muiswiel = 1 dB, dubbelklik = 90 dB")}
            onChange={(v) => engine.setAgcTop(v)}
          />
          <button
            disabled={!connected}
            className={state?.autoAgcEnabled ? "on" : ""}
            title={T("AGC-T automatisch net boven de ruisvloer houden")}
            onClick={() => engine.setAutoAgc(!state?.autoAgcEnabled)}
          >
            {T("auto")}
          </button>
        </div>
      )}
      {full && !fixed && (
        <div className="agc-custom">
          {!custom && <p className="dim small">{T("Profiel")}{" "}{agc.mode}{T(". Kies Custom om deze waarden zelf in te stellen.")}</p>}
          <Slider
            label={T("decay")}
            min={10}
            max={5000}
            step={10}
            value={agc.decayMs ?? preset.decay}
            disabled={!connected || !custom}
            format={(v) => `${v} ms`}
            onChange={(v) => update({ decayMs: v })}
          />
          <Slider
            label={T("hang")}
            min={10}
            max={5000}
            step={10}
            value={agc.hangMs ?? Math.max(10, preset.hang)}
            disabled={!connected || !custom}
            format={(v) => `${v} ms`}
            onChange={(v) => update({ hangMs: v })}
          />
          <Slider
            label={T("hang-drempel")}
            min={0}
            max={100}
            value={agc.hangThreshold ?? 0}
            disabled={!connected || !custom}
            format={(v) => `${v} %`}
            onChange={(v) => update({ hangThreshold: v })}
          />
          <Slider
            label={T("slope")}
            min={0}
            max={20}
            value={agc.slope ?? 0}
            disabled={!connected || !custom}
            format={(v) => `${v}`}
            onChange={(v) => update({ slope: v })}
          />
        </div>
      )}
    </div>
  );
}
