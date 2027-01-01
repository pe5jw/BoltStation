// MOX en TUNE: de knop mag niet op zenden blijven staan als de engine niet zendt.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EngineClient } from "../src/engine/client";

const RX = { mox: false, tun: false };

class Socket {
  static OPEN = 1;
  static last: Socket;
  readyState = 1;
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (ev: { data: ArrayBuffer }) => void;
  constructor() {
    Socket.last = this;
  }
  send() {}
  close() {}
}

let answer: () => Promise<Response>;
let engine: EngineClient;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("fetch", () => answer());
  answer = async () => new Response("{}");
  engine = new EngineClient("http://127.0.0.1:4040");
  engine.start();
  Socket.last.onopen?.();
});
afterEach(() => {
  engine.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const report = (mox: number, tun: number) => Socket.last.onmessage?.({ data: new Uint8Array([0x1c, mox, tun, 0, 0, 0]).buffer });
const refuse = async () => new Response(JSON.stringify({ error: "geen radio" }), { status: 409 });
const gone = async () => Promise.reject(new TypeError("Failed to fetch"));

it.each([["geweigerd", refuse], ["engine weg", gone]])("MOX aan, %s: terug naar ontvangen", async (_, how) => {
  answer = how;
  const press = engine.setMox(true);
  expect(engine.mox.get()).toEqual({ mox: true, tun: false }); // meteen zichtbaar
  expect(await press).toBeNull();
  expect(engine.mox.get()).toEqual(RX);
  expect(engine.lastError.get()).toBeTruthy();
});

it("TUNE geweigerd: terug naar ontvangen", async () => {
  answer = refuse;
  await engine.setTun(true);
  expect(engine.mox.get()).toEqual(RX);
});

it("MOX uit mislukt: blijft op zenden staan, want de engine zendt nog", async () => {
  await engine.setMox(true);
  report(1, 0);
  answer = gone;
  await engine.setMox(false);
  expect(engine.mox.get()).toEqual({ mox: true, tun: false });
});

it("MOX gelukt: blijft staan tot de engine iets anders meldt", async () => {
  await engine.setMox(true);
  expect(engine.mox.get().mox).toBe(true);
  report(1, 0);
  report(0, 0);
  expect(engine.mox.get()).toEqual(RX);
});

it("verbinding weg tijdens het zenden: niet meer op zenden", () => {
  report(1, 0);
  Socket.last.onclose?.();
  expect(engine.mox.get()).toEqual(RX);
  expect(engine.link.get()).toBe("offline");
});

it("zendslot: MOX aan wordt geweigerd, uit mag altijd", async () => {
  engine.txLock.set("analyse loopt");
  await expect(engine.setMox(true)).rejects.toThrow("analyse loopt");
  expect(engine.mox.get()).toEqual(RX);
  await engine.setMox(false);
});
