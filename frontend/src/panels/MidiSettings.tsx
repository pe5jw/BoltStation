import { useEffect, useState } from "react";
import {
  ENCODER_CHOICES,
  MIDI_ACTIONS,
  type MidiActionEvent,
  MIDI_GROUPS,
  describeControl,
  describeMessage,
  type ControlType,
  type EncoderSettings,
  type MidiActionDef,
  type MidiBinding,
  type MidiConfig,
  type MidiMessage,
} from "../midi/actions";
import { webMidiCall, webMidiListen, webMidiSupported } from "../midi/webmidi";

import { T } from "../i18n";
// MIDI-instellingen, naar het voorbeeld van BoltCatControl: per actie Leer / Bewerk / Wis.
// Een knop op de controller doet maar één ding.

interface Status {
  open: string | null;
  error: string | null;
  learning: string | null;
}
interface LearnEvent {
  state: "progress" | "done" | "failed";
  action: string;
  message: string;
}

const isTauri = () => "__TAURI_INTERNALS__" in window;

// Desktop-app: MIDI in Rust. Browser (webtoegang): Web MIDI, met dezelfde commando's en events.
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) return webMidiCall<T>(cmd, args);
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}
async function listenAny<T>(event: string, cb: (e: { payload: T }) => void): Promise<() => void> {
  if (!isTauri()) return webMidiListen(event, (p) => cb({ payload: p as T }));
  const { listen } = await import("@tauri-apps/api/event");
  return listen<T>(event, cb);
}

export function MidiSettings() {
  const [config, setConfig] = useState<MidiConfig | null>(null);
  const [devices, setDevices] = useState<string[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [last, setLast] = useState<MidiMessage | null>(null);
  const [learn, setLearn] = useState<LearnEvent | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<MidiActionEvent | null>(null);
  const [saved, setSaved] = useState<{ ok: boolean; text: string } | null>(null);

  const reload = async () => {
    setConfig(await call<MidiConfig>("midi_config"));
    setStatus(await call<Status>("midi_status"));
  };
  const refreshDevices = async () => setDevices(await call<string[]>("midi_devices"));

  useEffect(() => {
    if (!isTauri() && !webMidiSupported()) return;
    void reload();
    void refreshDevices();
    let offs: (() => void)[] = [];
    let gone = false;
    (async () => {
      const o = await Promise.all([
        listenAny<MidiMessage>("midi-message", (e) => setLast(e.payload)),
        listenAny<LearnEvent>("midi-learn", (e) => setLearn(e.payload)),
        listenAny("midi-config", () => void reload()),
        listenAny("midi-status", () => void call<Status>("midi_status").then(setStatus)),
        listenAny<string>("midi-safety", (e) => setNotice(e.payload)),
        listenAny<MidiActionEvent>("midi-action", (e) => setLastAction(e.payload)),
      ]);
      if (gone) o.forEach((f) => f());
      else offs = o;
    })();
    return () => {
      gone = true;
      offs.forEach((o) => o());
    };
  }, []);

  if (!isTauri() && !webMidiSupported())
    return <p className="dim">{T("Deze browser heeft geen Web MIDI. Gebruik Chrome of Edge (Safari kan het niet).")}</p>;
  if (!config) return <p className="dim">{T("laden…")}</p>;

  /** Opslaan in de app en teruglezen wat er echt actief is. */
  const save = async (next: MidiConfig, what?: (c: MidiConfig) => string) => {
    setConfig(next);
    try {
      setStatus(await call<Status>("midi_set_config", { config: next }));
      const active = await call<MidiConfig>("midi_config");
      setConfig(active);
      if (what) setSaved({ ok: true, text: `Opgeslagen en actief: ${what(active)}` });
    } catch (e) {
      setSaved({ ok: false, text: `Opslaan mislukt: ${e}` });
      setConfig(await call<MidiConfig>("midi_config").catch(() => next));
    }
  };
  const pttText = (c: MidiConfig) =>
    c.pttMode === "hold" ? T("PTT — zenden zolang de knop ingedrukt is") : "MOX — druk aan, nog eens drukken = uit";
  const bindingFor = (id: string) => config.bindings.find((b) => b.action === id);
  const setBinding = (b: MidiBinding) => {
    // een knop doet maar één ding: oude koppeling van deze actie én van deze knop weg
    const same = (x: MidiBinding) =>
      x.control.kind === b.control.kind && x.control.channel === b.control.channel && x.control.number === b.control.number;
    void save({ ...config, bindings: [...config.bindings.filter((x) => x.action !== b.action && !same(x)), b] });
  };
  const clear = (id: string) => void save({ ...config, bindings: config.bindings.filter((b) => b.action !== id) });
  const learning = learn?.state === "progress" ? learn.action : null;

  return (
    <div className="midi">
      <div className="row wrap">
        <label>
          <input type="checkbox" checked={config.enabled} onChange={(e) => void save({ ...config, enabled: e.target.checked })} />
          {T("MIDI aan")}
        </label>
        <label>
          <span className="slider-label">{T("apparaat")}</span>
          <select value={config.device ?? ""} onChange={(e) => void save({ ...config, device: e.target.value || null })}>
            <option value="">{T("— geen —")}</option>
            {[...new Set([...(config.device ? [config.device] : []), ...devices])].map((d) => (
              <option key={d} value={d}>
                {d}
                {devices.includes(d) ? "" : T(" (niet aangesloten)")}
              </option>
            ))}
          </select>
        </label>
        <button className="ghost" onClick={() => void refreshDevices()}>{T("vernieuw")}</button>
        <span className={`led ${status?.open ? "online" : "offline"}`} />
        <span className="dim">{status?.open ? T("open") : status?.error ?? T("niet open")}</span>
        <label>
          <span className="slider-label">{T("PTT")}</span>
          <select
            value={config.pttMode}
            onChange={(e) => void save({ ...config, pttMode: e.target.value as MidiConfig["pttMode"] }, pttText)}
          >
            <option value="hold">{T("PTT — zenden zolang ingedrukt")}</option>
            <option value="toggle">{T("MOX — druk aan / druk uit")}</option>
          </select>
        </label>
      </div>

      <div className="midi-monitor mono">
        <div>{last ? T("ontvangen: {0}", describeMessage(last)) : T("ontvangen: — (druk op of draai aan je controller)")}</div>
        <div>{T("actie:")}{" "}{lastAction ? describeAction(lastAction) : "—"}</div>
      </div>
      {saved && <div className={saved.ok ? "ok" : "error"}>{saved.text}</div>}
      {learn && (
        <div className={learn.state === "failed" ? "error" : learn.state === "done" ? "ok" : "learn"}>
          {learn.message}
        </div>
      )}
      {notice && <div className="error">{notice}</div>}
      <p className="dim small">
        {T("Klik op")}{" "}<b>{T("Leer")}</b> {T("en druk op (of draai aan) de knop van je controller, of vul hem in met")}{" "}<b>{T("Bewerk")}</b>{T(". Bij een draaiknop: eerst een paar klikjes rechtsom, dan linksom; het type wordt vanzelf herkend. Een knop doet maar één ding.")}
      </p>

      <div className="midi-list">
      {MIDI_GROUPS.map(({ group, actions }) => (
        <section key={group}>
          <h3>{group}</h3>
          {actions.map((a) => (
            <ActionRow
              key={a.id}
              def={a}
              binding={bindingFor(a.id)}
              learning={learning === a.id}
              editing={editing === a.id}
              onLearn={() => void call("midi_learn", { action: a.id, turn: !!a.turn })}
              onCancel={() => {
                void call("midi_cancel_learn");
                setLearn(null);
              }}
              onEdit={() => setEditing(editing === a.id ? null : a.id)}
              onClear={() => clear(a.id)}
              onSave={(b) => {
                setBinding(b);
                setEditing(null);
              }}
            />
          ))}
        </section>
      ))}
      </div>
    </div>
  );
}

function ActionRow(p: {
  def: MidiActionDef;
  binding?: MidiBinding;
  learning: boolean;
  editing: boolean;
  onLearn: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onClear: () => void;
  onSave: (b: MidiBinding) => void;
}) {
  return (
    <>
      <div className="midi-row">
        <span className="midi-label">{p.def.label}</span>
        {p.learning ? (
          <button className="on" onClick={p.onCancel}>{T("stop")}</button>
        ) : (
          <button onClick={p.onLearn} title={p.def.turn ? T("Draai rechtsom, dan linksom") : T("Druk op de knop")}>{T("Leer")}</button>
        )}
        <button className="ghost" onClick={p.onEdit}>{T("Bewerk")}</button>
        <button className="ghost" disabled={!p.binding} onClick={p.onClear}>{T("Wis")}</button>
        <span className="mono midi-binding">{p.binding ? describeControl(p.binding.control, p.binding.encoder) : "—"}</span>
      </div>
      {p.editing && <Editor def={p.def} binding={p.binding} onSave={p.onSave} />}
    </>
  );
}

function Editor({ def, binding, onSave }: { def: MidiActionDef; binding?: MidiBinding; onSave: (b: MidiBinding) => void }) {
  const [kind, setKind] = useState<"noteOn" | "controlChange">(binding?.control.kind === "noteOn" ? "noteOn" : "controlChange");
  const [channel, setChannel] = useState(binding?.control.channel ?? 1);
  const [number, setNumber] = useState(binding?.control.number ?? 0);
  const [type, setType] = useState<ControlType>(binding?.control.type ?? (def.turn ? "encoder" : "button"));
  const [enc, setEnc] = useState<EncoderSettings>(binding?.encoder ?? ENCODER_CHOICES[0].enc);
  const choice = Math.max(0, ENCODER_CHOICES.findIndex((c) => c.enc.mode === enc.mode && (enc.mode !== "offset" || c.enc.center === enc.center)));

  return (
    <div className="midi-editor row wrap">
      <select value={kind} onChange={(e) => setKind(e.target.value as "noteOn" | "controlChange")}>
        <option value="controlChange">{T("CC")}</option>
        <option value="noteOn">{T("Noot")}</option>
      </select>
      <label>
        {T("nr")}{" "}<input type="number" min={0} max={127} value={number} onChange={(e) => setNumber(Math.max(0, Math.min(127, +e.target.value)))} style={{ width: "4em" }} />
      </label>
      <label>
        {T("kanaal")}{" "}<input type="number" min={1} max={16} value={channel} onChange={(e) => setChannel(Math.max(1, Math.min(16, +e.target.value)))} style={{ width: "3.5em" }} />
      </label>
      <select value={type} onChange={(e) => setType(e.target.value as ControlType)}>
        <option value="button">{T("knop")}</option>
        <option value="encoder">{T("encoder (eindeloos)")}</option>
        <option value="knob">{T("draaiknop/schuif (0–127)")}</option>
      </select>
      {type === "encoder" && (
        <select value={choice} onChange={(e) => setEnc({ ...ENCODER_CHOICES[+e.target.value].enc, invert: enc.invert })}>
          {ENCODER_CHOICES.map((c, i) => (
            <option key={i} value={i}>{c.label}</option>
          ))}
        </select>
      )}
      {type !== "button" && (
        <label>
          <input type="checkbox" checked={enc.invert} onChange={(e) => setEnc({ ...enc, invert: e.target.checked })} />
          {T("richting omdraaien")}
        </label>
      )}
      <button
        className="primary"
        onClick={() =>
          onSave({
            action: def.id,
            control: { kind, channel, number, type },
            encoder: type === "button" ? undefined : enc,
          })
        }
      >
        {T("opslaan")}
      </button>
    </div>
  );
}

function describeAction(a: MidiActionEvent): string {
  const label = MIDI_ACTIONS.get(a.action)?.label ?? a.action;
  switch (a.event) {
    case "on":
      return `${label} → zenden aan`;
    case "off":
      return `${label} → zenden uit`;
    case "toggle":
      return `${label} → omschakelen (MOX)`;
    case "turn":
      return `${label} → ${a.steps > 0 ? "+" : ""}${a.steps}`;
    case "value":
      return `${label} → stand ${a.value}`;
    default:
      return `${label} → ${a.event === "press" ? "ingedrukt" : "losgelaten"}`;
  }
}
