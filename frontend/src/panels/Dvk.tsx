import { Fragment, useEffect, useRef, useState } from "react";
import { DVK_SLOTS, dvkDelete, dvkImport, dvkLabels, dvkLoad, dvkOperator, dvkSetOperator, dvkSlots, type DvkOperators, dvkPlay, dvkRecStart, dvkRecStatus, dvkRecStop, dvkSave, dvkSetLabels } from "../engine/dvk";
import { useEngine, useSignal } from "../engine/hooks";
import { previewLocal, stopTxAudio, txPlaying } from "../engine/txaudio";
import {
  ttsAvailable,
  ttsGenerate,
  ttsInstallPiper,
  ttsInstallVoice,
  ttsLoadSettings,
  ttsOpenDir,
  ttsRemoveVoice,
  ttsSaveSettings,
  ttsStatus,
  replacementIssues,
  spokenText,
  makeLetters,
  lettersStatus,
  type TtsGender,
  type TtsLang,
  type TtsSettings,
  type TtsSlot,
  type TtsStatus,
} from "../engine/tts";

import { T } from "../i18n";
// Spraakgeheugen beheren: per F-toets opnemen (via de microfoon in Audio),
// een bestand inladen, beluisteren, uitzenden of wissen.

export const DVK_DEFAULT_LABELS: Record<number, string> = { 1: "CQ", 2: "uitwisseling", 3: "TU", 4: "mijn call", 5: "", 6: "AGN?", 7: "", 8: "" };

export function DvkEditor() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const playing = useSignal(txPlaying);
  const connected = state?.status === "Connected";
  const [slots, setSlots] = useState<Record<number, { bytes: number; shared: boolean }>>({});
  const have: Record<number, number> = Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, v.bytes]));
  const [ops, setOps] = useState<DvkOperators>({ current: null, list: [] });
  const [newOp, setNewOp] = useState("");
  const opRef = useRef<string | null>(null);
  opRef.current = ops.current;
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [rec, setRec] = useState<{ slot: number; sec: number; peak: number } | null>(null);
  const recTimer = useRef(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileFor = useRef<number>(0);
  // tekst → spraak (alleen in de desktop-app)
  const tts = ttsAvailable();
  const [tset, setTset] = useState<TtsSettings | null>(null);
  const [tstat, setTstat] = useState<TtsStatus | null>(null);
  const [textOpen, setTextOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const saveTimer = useRef(0);
  useEffect(() => {
    if (!tts) return;
    void ttsLoadSettings().then(setTset);
    void ttsStatus().then(setTstat).catch(() => {});
  }, [tts]);
  const updateTts = (n: TtsSettings) => {
    setTset(n);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void ttsSaveSettings(n).catch(() => {}), 400);
  };
  const slotTts = (slot: number): TtsSlot => tset?.slots[slot] ?? { text: "", lang: "en", gender: "man" };
  const setSlotTts = (slot: number, v: Partial<TtsSlot>) => tset && updateTts({ ...tset, slots: { ...tset.slots, [slot]: { ...slotTts(slot), ...v } } });
  const generate = async (slot: number, save: boolean) => {
    if (!tset) return;
    setBusy(`F${slot}`);
    setMsg(null);
    try {
      const s = await ttsGenerate(slotTts(slot), tset);
      if (save) {
        await dvkSave(slot, s);
        if (!label(slot).trim()) setLabel(slot, slotTts(slot).text.slice(0, 20));
        setMsg({ ok: true, text: `F${slot} gemaakt uit tekst (${(s.length / 48000).toFixed(1)} s).` });
        reload();
      } else void previewLocal(s);
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message ?? e) });
    } finally {
      setBusy(null);
    }
  };
  const fileInput = useRef<HTMLInputElement>(null);

  const reload = () => {
    dvkSlots().then(setSlots).catch((e) => setMsg({ ok: false, text: String(e) }));
    dvkLabels().then(setLabels).catch(() => {});
    dvkOperator().then(setOps).catch(() => {});
  };
  useEffect(reload, []);
  // Not1MM-plus kan de operator wisselen (Ctrl+O): af en toe nakijken
  useEffect(() => {
    const t = window.setInterval(() => {
      dvkOperator()
        .then((o) => {
          if (o.current !== opRef.current) reload();
        })
        .catch(() => {});
    }, 3000);
    return () => window.clearInterval(t);
  }, []);
  const chooseOperator = async (op: string | null) => {
    try {
      await dvkSetOperator(op);
      setNewOp("");
      setMsg({ ok: true, text: op ? T("Opnames van {0}. Wat {0} niet zelf heeft, komt uit de gewone opnames.", op) : T("Gewone opnames (geen operator).") });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message ?? e) });
    }
  };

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
        {T("Klik op ● opnemen, spreek je bericht in en klik op ■ stop.")}{" "}{"__TAURI_INTERNALS__" in window ? T("De microfoon uit Audio wordt gebruikt") : T("De microfoon van deze browser wordt gebruikt; de opname wordt op de pc met de radio bewaard")} {T("(max. 60 s). Stilte aan begin en eind wordt weggeknipt en het niveau gelijkgetrokken.")}
      </p>
      <div className="row dvk-operator">
        <span className="dim">{T("Operator")}</span>
        <select value={ops.current ?? ""} disabled={!!rec} onChange={(e) => void chooseOperator(e.target.value || null)}>
          <option value="">{T("— geen (gewone opnames) —")}</option>
          {[...new Set([...ops.list, ...(ops.current ? [ops.current] : [])])].map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
        <input
          className="dvk-label"
          value={newOp}
          placeholder={T("nieuwe operator (call)")}
          onChange={(e) => setNewOp(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === "Enter" && newOp.trim() && void chooseOperator(newOp.trim())}
        />
        <button className="ghost" disabled={!newOp.trim() || !!rec} onClick={() => void chooseOperator(newOp.trim())}>
          {T("toevoegen")}
        </button>
      </div>
      <p className="dim small">
        {T("Bij multi-op neemt elke operator zijn eigen F1–F8 en letters op. Not1MM-plus wisselt mee met Ctrl+O (OPON).")}
      </p>
      {rec && (
        <div className="row dvk-meter">
          <span className="warn mono">● F{rec.slot} {rec.sec.toFixed(1)} s</span>
          <div className="lvl">
            <div style={{ width: `${Math.min(100, rec.peak * 100)}%`, background: rec.peak > 0.95 ? "#ff6b4a" : undefined }} />
          </div>
          <span className="dim small">{rec.peak > 0.95 ? T("te hard") : rec.peak < 0.05 ? T("te zacht?") : ""}</span>
        </div>
      )}
      <table className="dvk-table">
        <tbody>
          {DVK_SLOTS.map((slot) => (
            <Fragment key={slot}>
            <tr>
              <td className="dim">F{slot}</td>
              <td>
                <input className="dvk-label" value={label(slot)} placeholder={T("naam")} onChange={(e) => setLabel(slot, e.target.value)} />
              </td>
              <td className="dim small mono" title={slots[slot]?.shared ? T("Uit de gewone opnames: deze operator heeft dit geheugen niet zelf") : undefined}>
                {have[slot] ? `${(Math.max(0, have[slot] - 44) / 96000).toFixed(1)} s${slots[slot]?.shared ? ` ${T("(gewoon)")}` : ""}` : T("leeg")}
              </td>
              <td className="dvk-actions">
                <button
                  className={rec?.slot === slot ? "warn" : ""}
                  disabled={(!!rec && rec.slot !== slot) || !!playing}
                  onClick={() => void record(slot)}
                  title={T("Klik = opname starten, nog eens = stoppen (zender blijft uit)")}
                >
                  {rec?.slot === slot ? T("■ stop") : T("● opnemen")}
                </button>
                <button
                  className="ghost"
                  disabled={!!rec}
                  onClick={() => {
                    fileFor.current = slot;
                    fileInput.current?.click();
                  }}
                  title={T("WAV- of MP3-bestand inladen")}
                >
                  {T("bestand…")}
                </button>
                <button className="ghost" disabled={!have[slot]} onClick={() => void preview(slot)} title={T("Beluisteren op de pc (niet uitzenden)")}>
                  {T("▶ luister")}
                </button>
                <button
                  className={playing?.label === `F${slot}` ? "warn" : ""}
                  disabled={!have[slot] || !connected || !!rec}
                  onClick={() => (playing ? stopTxAudio() : void dvkPlay(engine, slot))}
                  title={T("Uitzenden (zender gaat aan)")}
                >
                  {playing?.label === `F${slot}` ? T("■ stop") : T("zend")}
                </button>
                <button
                  className="ghost"
                  disabled={!have[slot] || slots[slot]?.shared}
                  onClick={() => void dvkDelete(slot).then(reload)}
                  title={T("Opname wissen")}
                >
                  {T("wis")}
                </button>
                {tts && (
                  <button
                    className={textOpen === slot ? "on" : "ghost"}
                    onClick={() => setTextOpen(textOpen === slot ? null : slot)}
                    title={T("Dit geheugen laten maken uit tekst (tekst → spraak)")}
                  >
                    {T("tekst…")}
                  </button>
                )}
              </td>
            </tr>
            {tts && tset && textOpen === slot && (
              <tr className="dvk-tts-row">
                <td />
                <td colSpan={3}>
                  <textarea
                    rows={2}
                    value={slotTts(slot).text}
                    placeholder={T("bv. CQ contest, CQ contest, this is PE5JW, PE5JW, contest")}
                    onChange={(e) => setSlotTts(slot, { text: e.target.value })}
                  />
                  {slotTts(slot).text.trim() && spokenText(slotTts(slot), tset) !== slotTts(slot).text && (
                    <div className="dim small" title={T("Na de uitspraakregels en het spellen van roepletters")}>
                      {T("Uitgesproken:")} <span className="mono">{spokenText(slotTts(slot), tset)}</span>
                    </div>
                  )}
                  <div className="row wrap">
                    <select value={slotTts(slot).lang} onChange={(e) => setSlotTts(slot, { lang: e.target.value as TtsLang })}>
                      <option value="en">{T("Engels")}</option>
                      <option value="nl">{T("Nederlands")}</option>
                    </select>
                    <select value={slotTts(slot).gender} onChange={(e) => setSlotTts(slot, { gender: e.target.value as TtsGender })}>
                      <option value="man">{T("man (")}{tset.voices[slotTts(slot).lang].man})</option>
                      <option value="vrouw">{T("vrouw (")}{tset.voices[slotTts(slot).lang].vrouw})</option>
                    </select>
                    <label className="row" title={T("Snelheid voor dit geheugen; vinkje uit = de algemene snelheid hieronder")}>
                      <input
                        type="checkbox"
                        checked={slotTts(slot).speed !== undefined}
                        onChange={(e) => setSlotTts(slot, { speed: e.target.checked ? tset.speed : undefined })}
                      />
                      {T("eigen snelheid")}
                    </label>
                    {slotTts(slot).speed !== undefined ? (
                      <>
                        <input
                          type="range"
                          min={0.7}
                          max={1.2}
                          step={0.01}
                          value={slotTts(slot).speed}
                          onChange={(e) => setSlotTts(slot, { speed: Number(e.target.value) })}
                        />
                        <span className="mono small">{slotTts(slot).speed!.toFixed(2)}</span>
                      </>
                    ) : (
                      <span className="dim small">{T("standaard (")}{tset.speed.toFixed(2)})</span>
                    )}
                    <button className="ghost" disabled={!!busy || !slotTts(slot).text.trim()} onClick={() => void generate(slot, false)} title={T("Maken en beluisteren, niet bewaren")}>
                      {T("▶ voorbeeld")}
                    </button>
                    <button disabled={!!busy || !slotTts(slot).text.trim() || !!rec} onClick={() => void generate(slot, true)} title={T("Maken en bewaren als F{0}", slot)}>
                      {busy === `F${slot}` ? T("bezig…") : T("maak F{0}", slot)}
                    </button>
                  </div>
                </td>
              </tr>
            )}
            </Fragment>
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
      {tts && tset && <TtsSetup set={tset} update={updateTts} status={tstat} setStatus={setTstat} setMsg={setMsg} />}
    </div>
  );
}

/** Piper, stemmen, snelheid en uitspraaklijsten. */
function TtsSetup({
  set,
  update,
  status,
  setStatus,
  setMsg,
}: {
  set: TtsSettings;
  update: (s: TtsSettings) => void;
  status: TtsStatus | null;
  setStatus: (s: TtsStatus) => void;
  setMsg: (m: { ok: boolean; text: string } | null) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (what: string, f: () => Promise<TtsStatus>) => {
    setBusy(what);
    setMsg(null);
    try {
      setStatus(await f());
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message ?? e) });
    } finally {
      setBusy(null);
    }
  };
  const installed = (lang: TtsLang) => (status?.voices ?? []).filter((v) => v.lang === lang && v.installed);
  const voiceSelect = (lang: TtsLang, g: TtsGender) => (
    <select
      value={set.voices[lang][g]}
      onChange={(e) => update({ ...set, voices: { ...set.voices, [lang]: { ...set.voices[lang], [g]: e.target.value } } })}
    >
      {!installed(lang).some((v) => v.id === set.voices[lang][g]) && <option value={set.voices[lang][g]}>{set.voices[lang][g]} {T("(niet geïnstalleerd)")}</option>}
      {installed(lang).map((v) => (
        <option key={v.id} value={v.id}>
          {v.id}
        </option>
      ))}
    </select>
  );
  return (
    <details className="dvk-tts" open={!status?.piper}>
      <summary>{T("Tekst → spraak (Piper)")}</summary>
      <p className="dim small">
        {T("Maakt spraakgeheugens uit tekst, volledig op deze pc. Piper en de stemmen worden alleen gedownload als je hieronder op downloaden drukt (eenmalig, via internet); daarna werkt het offline. Opslag:")}{" "}<code>{status?.dir ?? T("data/tts")}</code>.
      </p>
      <div className="row wrap">
        {status?.piper ? (
          <span className="ok small">{T("Piper geïnstalleerd")}</span>
        ) : (
          <button disabled={!!busy} onClick={() => void act("piper", ttsInstallPiper)} title={T("Piper 2023.11.14-2 (MIT) van GitHub, ±25 MB")}>
            {busy === "piper" ? T("downloaden…") : T("Piper downloaden")}
          </button>
        )}
        <button className="ghost" onClick={() => void ttsOpenDir()} title={T("Map openen (zelf een stem neerzetten, MODEL_CARD lezen)")}>
          {T("map openen")}
        </button>
      </div>
      <table className="dvk-voices">
        <tbody>
          {(status?.voices ?? []).map((v) => (
            <tr key={v.id}>
              <td className="mono small">{v.id}</td>
              <td className="dim small">{T(v.note)}</td>
              <td className={`small ${v.custom || v.license.includes("NC") ? "warn" : "dim"}`} title={v.custom ? T("Niet uit de lijst met vrije stemmen: controleer de licentie in de MODEL_CARD") : T("Licentie van de stem")}>
                {T(v.license)}
              </td>
              <td>
                {v.installed ? (
                  <button className="ghost" disabled={!!busy} onClick={() => void act(v.id, () => ttsRemoveVoice(v.id))}>
                    {T("verwijderen")}
                  </button>
                ) : (
                  <button disabled={!!busy} onClick={() => void act(v.id, () => ttsInstallVoice(v.id))} title={T("Downloaden van Hugging Face (rhasspy/piper-voices), ±60 MB")}>
                    {busy === v.id ? T("downloaden…") : T("downloaden")}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="dim small">
        {T("De stemmen zijn vrij te gebruiken (public domain, CC0, CC BY), behalve die met \"CC BY-NC\": die alleen niet-commercieel, zoals amateurradio. Een andere stem kun je zelf in")}{" "}
        <code>{T("voices")}</code> {T("zetten (")}<code>{T(".onnx")}</code> + <code>{T(".onnx.json")}</code>{T("); controleer dan zelf de licentie: veel Piper-stemmen zijn alleen voor onderzoek of niet-commercieel gebruik.")}
      </p>
      <div className="dvk-tts-voices">
        <span>{T("Engels")}</span>
        <label>{T("man")}{" "}{voiceSelect("en", "man")}</label>
        <label>{T("vrouw")}{" "}{voiceSelect("en", "vrouw")}</label>
        <span>{T("Nederlands")}</span>
        <label>{T("man")}{" "}{voiceSelect("nl", "man")}</label>
        <label>{T("vrouw")}{" "}{voiceSelect("nl", "vrouw")}</label>
      </div>
      <label className="row" title={T("1,00 = normaal; iets langzamer is beter verstaanbaar bij DX")}>
        {T("snelheid")}
        <input type="range" min={0.7} max={1.6} step={0.01} value={set.speed} onChange={(e) => update({ ...set, speed: Number(e.target.value) })} />
        <span className="mono small">{set.speed.toFixed(2)}</span>
      </label>
      <label className="row" title={T("Bv. PA6D wordt \"Papa Alpha Six Delta\" (Engels) of \"Papa Alpha Zes Delta\" (Nederlands). Eigen uitspraakregels gaan voor.")}>
        <input type="checkbox" checked={set.spell !== false} onChange={(e) => update({ ...set, spell: e.target.checked })} />
        {T("Roepletters spellen in het NAVO-alfabet")}
      </label>
      <LettersMaker set={set} />
      <div className="dvk-tts-replace">
        {(["en", "nl"] as const).map((lang) => (
          <label key={lang}>
            {T("Uitspraak")}{" "}{lang === "en" ? T("Engels") : T("Nederlands")} <span className="dim small">{T("(per regel: zoek=vervang)")}</span>
            <textarea
              rows={5}
              value={set.replace[lang]}
              onChange={(e) => update({ ...set, replace: { ...set.replace, [lang]: e.target.value } })}
            />
            {replacementIssues(set.replace[lang]).map((r) => (
              <span key={r.line} className="error tts-issue">
                {T("Regel {0} wordt overgeslagen:", r.line)} <code>{r.text}</code>{" "}
                {r.why === "no-eq" ? T("er staat geen '='.") : r.why === "no-key" ? T("niets vóór de '='.") : T("staat er al eerder in; alleen de eerste telt.")}
                {r.fix && (
                  <>
                    {" "}{T("Bedoel je")} <code>{r.fix}</code>?{" "}
                    <button
                      className="ghost small"
                      onClick={() => {
                        const lines = set.replace[lang].split(/\r?\n/);
                        lines[r.line - 1] = r.fix!;
                        update({ ...set, replace: { ...set.replace, [lang]: lines.join("\n") } });
                      }}
                    >
                      {T("verbeteren")}
                    </button>
                  </>
                )}
              </span>
            ))}
          </label>
        ))}
      </div>
    </details>
  );
}

/**
 * a–z en 0–9 als losse WAV-bestanden in data/dvk/letters, voor loggers die
 * roepnamen en volgnummers uit losse bestanden opbouwen (Not1MM met patch N4).
 */
function LettersMaker({ set }: { set: TtsSettings }) {
  const [lang, setLang] = useState<TtsLang>("en");
  const [gender, setGender] = useState<TtsGender>("man");
  const [nato, setNato] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [info, setInfo] = useState<{ count: number; dir: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void lettersStatus().then(setInfo).catch(() => {});
  }, []);
  const run = async () => {
    setErr(null);
    try {
      await makeLetters(set, lang, gender, nato, (d, n) => setBusy(`${d}/${n}`));
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    }
    setBusy(null);
    void lettersStatus().then(setInfo).catch(() => {});
  };
  return (
    <div className="dvk-letters">
      <b>{T("Letters en cijfers voor Not1MM")}</b>
      <p className="dim small">
        {T("Maakt a–z en 0–9 als losse spraakbestanden. Not1MM (contest-build met patch N4) spelt daarmee de roepnaam van de tegenstation en volgnummers, en speelt met [f1]…[f8] je spraakgeheugens van BoltStation af. Opslag:")}{" "}
        <code>{info?.dir ?? "data/dvk/letters"}</code>
        {info && <> · {T("{0} van 36 aanwezig", info.count)}</>}
      </p>
      <div className="row wrap">
        <select value={lang} onChange={(e) => setLang(e.target.value as TtsLang)} disabled={!!busy}>
          <option value="en">{T("Engels")}</option>
          <option value="nl">{T("Nederlands")}</option>
        </select>
        <select value={gender} onChange={(e) => setGender(e.target.value as TtsGender)} disabled={!!busy}>
          <option value="man">{T("man")}</option>
          <option value="vrouw">{T("vrouw")}</option>
        </select>
        <label className="row" title={T("Aan: \"Alpha\", \"Bravo\" …; uit: de letter zelf")}>
          <input type="checkbox" checked={nato} onChange={(e) => setNato(e.target.checked)} disabled={!!busy} />
          {T("NAVO-alfabet")}
        </label>
        <button disabled={!!busy} onClick={() => void run()}>
          {busy ? T("bezig… {0}", busy) : T("Letters en cijfers maken")}
        </button>
      </div>
      {err && <div className="error">{err}</div>}
    </div>
  );
}
