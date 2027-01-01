// Tegen een echte engine zonder radio: VITE_ENGINE=http://127.0.0.1:4040 npm test
import { describe, expect, it } from "vitest";
import { EngineClient } from "../src/engine/client";

const url = import.meta.env.VITE_ENGINE as string | undefined;

/** Wat de frontend uit /api/state leest. Verdwijnt of verandert er een naam in de engine, dan is dit rood. */
const FIELDS = [
  "status", "endpoint", "vfoHz", "mode", "filterLowHz", "filterHighHz", "txFilterLowHz", "txFilterHighHz", "cwPitchHz",
  "rxFilterPhase", "txFilterPhase", "rxFilterWindow", "txFilterWindow", "splitEnabled", "splitTxHz", "sampleRate", "zoomLevel",
  "attenDb", "drivePct", "micGainDb", "rxAfGainDb", "rxLevelerEnabled", "txMonitorEnabled", "agcTopDb", "autoAgcEnabled", "agc",
  "cfc", "nr", "autoAttEnabled", "attOffsetDb", "adcOverloadWarning", "driveMaxPct", "tunePct", "psEnabled", "psAuto", "psSingle",
  "psAutoAttenuate", "psMemoryCorrection", "psMoxDelaySec", "psLoopDelaySec", "psAmpDelayNs", "psHwPeak", "psHwPeakDefault",
  "psTxFeedbackAttenuationDb", "psTxFeedbackAttenuationDbMin", "psCorrecting", "psCalibrationStalled", "twoToneEnabled",
  "wdspNr3RnnrAvailable", "nr3ModelName", "dexp", "rxLeveler", "txLeveling",
];

describe.skipIf(!url)("echte engine", () => {
  it("/api/state heeft alle velden die de frontend leest", async () => {
    const state = (await (await fetch(`${url}/api/state`)).json()) as Record<string, unknown>;
    expect(FIELDS.filter((f) => !(f in state))).toEqual([]);
  });

  it("weigert te zenden zonder radio, en de knop gaat terug", async () => {
    const engine = new EngineClient(url!);
    expect(await engine.setMox(true)).toBeNull();
    expect(engine.mox.get()).toEqual({ mox: false, tun: false });
    expect(engine.lastError.get()).toBeTruthy();
  });
});
