/* Contest-monitor voor Renfield-plus. Geen bibliotheken: canvas en fetch.
 * Peilt elke 2 s de API; QSO's komen er stapsgewijs bij (alleen nieuwe rijen). */
"use strict";
(() => {
  const POLL_MS = 2000;
  const css = getComputedStyle(document.body);
  const v = (name) => css.getPropertyValue(name).trim();
  const SERIES = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v(`--series-${i}`));
  const OTHER = v("--other");
  const C = {
    surface0: v("--surface-0"), surface1: v("--surface-1"), surface2: v("--surface-2"), line: v("--line"),
    text: v("--text-primary"), text2: v("--text-secondary"), land: v("--land"), landEdge: v("--land-edge"),
  };
  // Banden in vaste volgorde, elk met een vaste kleur (de kleur volgt de band, nooit de rangorde).
  const BANDS = [
    ["160", 1.8, 2.0, SERIES[0]], ["80", 3.5, 4.0, SERIES[1]], ["40", 7.0, 7.3, SERIES[2]],
    ["20", 14.0, 14.35, SERIES[3]], ["15", 21.0, 21.45, SERIES[4]], ["10", 28.0, 29.7, SERIES[5]],
    ["30", 10.1, 10.15, SERIES[6]], ["17", 18.068, 18.168, SERIES[6]], ["12", 24.89, 24.99, SERIES[6]],
    ["6", 50, 54, SERIES[7]], ["2", 144, 148, SERIES[7]], ["70cm", 420, 450, SERIES[7]],
  ];
  const BAND_ORDER = BANDS.map((b) => b[0]);
  function bandName(raw) {
    const s = String(raw ?? "").trim().toLowerCase().replace(/m$/, "");
    const f = Number(s);
    if (!Number.isFinite(f)) return s || "?";
    for (const [name, lo, hi] of BANDS) if (f >= lo - 0.001 && f <= hi + 0.001) return name;
    return s; // al een bandnaam ("160", "20") of iets onbekends
  }
  const MODES = ["CW", "SSB", "Digi"];
  function modeGroup(mode) {
    const m = String(mode || "").toUpperCase();
    if (["SSB", "USB", "LSB", "AM", "FM", "PH"].includes(m)) return "SSB";
    if (m === "CW" || m === "CW-R") return "CW";
    return "Digi";
  }
  const bandColor = (name) => (BANDS.find((b) => b[0] === name) || [0, 0, 0, OTHER])[3];
  const bandRank = (name) => { const i = BAND_ORDER.indexOf(name); return i < 0 ? 99 : i; };

  const $ = (id) => document.getElementById(id);
  const fmtInt = (n) => (n == null ? "–" : Number(n).toLocaleString("nl-NL"));
  const parseTs = (ts) => (ts ? Date.parse(ts.replace(" ", "T").slice(0, 19) + "Z") : NaN);
  const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);
  const dur = (ms) => {
    if (!Number.isFinite(ms) || ms < 0) return "–";
    const m = Math.floor(ms / 60000);
    return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  };
  const params = new URLSearchParams(location.search);
  if (params.get("kiosk") === "1") document.body.classList.add("kiosk");
  const MAP_ONLY = location.pathname.replace(/\/+$/, "") === "/kaart";
  document.body.classList.toggle("map-only", MAP_ONLY);
  $(MAP_ONLY ? "view-map" : "view-all").setAttribute("aria-current", "page");
  for (const a of document.querySelectorAll(".views a")) a.href = a.getAttribute("href") + location.search;

  // Vensters aan/uit met de knoppen bovenin; wat uit staat verdwijnt, de rest schuift door.
  const HIDE_KEY = "renfield-monitor-uit";
  const off = new Set(JSON.parse(localStorage.getItem(HIDE_KEY) || "[]"));
  const PANELS = [...document.querySelectorAll(".panel")].map((panel) => ({
    panel, id: [...panel.classList].find((c) => c.endsWith("-panel")), title: panel.querySelector("h2").textContent,
  }));
  // Dynamische indeling: de zichtbare vensters worden over twee kolommen verdeeld, telkens in de
  // kortste kolom, zodat er geen gaten overblijven. Met de kaart erbij is links breder (kaart en
  // rate staan daar vast); zonder kaart zijn de kolommen even breed.
  const cols = [...document.querySelectorAll(".col")];
  const narrow = window.matchMedia("(max-width: 1100px)");
  function arrange() {
    const visible = PANELS.filter(({ panel }) => !panel.hidden);
    const grid = $("grid");
    const mapOn = visible.some((v) => v.id === "map-panel");
    const two = !MAP_ONLY && !narrow.matches && visible.length > 1;
    grid.classList.toggle("one", !two);
    grid.classList.toggle("even", two && !mapOn);
    const place = cols.map(() => []);
    if (!two) place[0] = visible.map((v) => v.panel);
    else {
      const h = [0, 0];
      for (const { panel, id } of visible) {
        let c = h[0] <= h[1] ? 0 : 1;
        if (mapOn && (id === "map-panel" || id === "rate-panel")) c = 0;
        place[c].push(panel); h[c] += panel.offsetHeight + 12;
      }
    }
    place.forEach((list, i) => {
      const same = list.length === cols[i].children.length && list.every((p, k) => cols[i].children[k] === p);
      if (!same) for (const p of list) cols[i].appendChild(p);
      cols[i].hidden = !list.length;
    });
    for (const { panel } of PANELS) if (panel.hidden && !cols.some((c) => c.contains(panel))) cols[0].appendChild(panel);
  }
  function layout() {
    for (const { panel, id } of PANELS) panel.hidden = !MAP_ONLY && off.has(id);
    arrange();
    for (const btn of document.querySelectorAll("#toggles .chip")) btn.setAttribute("aria-pressed", String(!off.has(btn.dataset.id)));
  }
  narrow.addEventListener("change", () => { arrange(); if (store.state) render(); });
  for (const { id, title } of PANELS) {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "chip"; btn.dataset.id = id; btn.textContent = title;
    btn.addEventListener("click", () => {
      off.has(id) ? off.delete(id) : off.add(id);
      localStorage.setItem(HIDE_KEY, JSON.stringify([...off]));
      layout();
      if (store.state) { render(); arrange(); render(); }
    });
    $("toggles").appendChild(btn);
  }
  layout();
  const store = { qsos: [], lastRowid: 0, state: null, activity: null, hidden: new Set(), hiddenModes: new Set(), online: true };

  async function getJSON(url) {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  }

  // ------------------------------------------------------------------ zon en grayline
  function subsolar(ms) {
    // NOAA-benadering; nauwkeurig tot ruim binnen een graad, genoeg voor een grayline.
    const d = new Date(ms);
    const jd = ms / 86400000 + 2440587.5;
    const n = jd - 2451545.0;
    const L = (280.46 + 0.9856474 * n) % 360;
    const g = ((357.528 + 0.9856003 * n) % 360) * Math.PI / 180;
    const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * Math.PI / 180;
    const eps = (23.439 - 0.0000004 * n) * Math.PI / 180;
    const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
    const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
    let eqt = (L * Math.PI / 180 - ra); // tijdsvereffening (rad)
    eqt = Math.atan2(Math.sin(eqt), Math.cos(eqt));
    const utcH = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
    const lon = -15 * (utcH - 12) - eqt * 180 / Math.PI;
    return { lat: dec * 180 / Math.PI, lon: ((lon + 540) % 360) - 180 };
  }
  const GRAY_W = 360, GRAY_H = 180;
  const grayCanvas = document.createElement("canvas");
  grayCanvas.width = GRAY_W; grayCanvas.height = GRAY_H;
  let grayAt = 0;
  function drawGrayline(ms) {
    const sun = subsolar(ms);
    const ctx = grayCanvas.getContext("2d");
    const img = ctx.createImageData(GRAY_W, GRAY_H);
    const sd = Math.sin(sun.lat * Math.PI / 180), cd = Math.cos(sun.lat * Math.PI / 180);
    for (let y = 0; y < GRAY_H; y++) {
      const lat = (90 - (y + 0.5) * 180 / GRAY_H) * Math.PI / 180;
      const sl = Math.sin(lat), cl = Math.cos(lat);
      for (let x = 0; x < GRAY_W; x++) {
        const lon = -180 + (x + 0.5) * 360 / GRAY_W;
        const h = (lon - sun.lon) * Math.PI / 180;
        const alt = Math.asin(sl * sd + cl * cd * Math.cos(h)) * 180 / Math.PI;
        // Dag: niets. Schemering (0 tot -18 graden): oplopend donker. Nacht: donkerst.
        let a = 0;
        if (alt < 0.8) a = alt <= -18 ? 0.62 : 0.18 + 0.44 * Math.min(1, (0.8 - alt) / 18.8);
        const i = (y * GRAY_W + x) * 4;
        img.data[i] = 2; img.data[i + 1] = 4; img.data[i + 2] = 10; img.data[i + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    grayAt = ms;
  }

  // ---------------------------------------------------------------------- de kaart
  const map = { canvas: $("map"), rings: null, base: null, w: 0, h: 0, dpr: 1, points: [] };
  const proj = (lat, lon) => [((lon + 180) / 360) * map.w, ((90 - lat) / 180) * map.h];
  function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

  function sizeMap() {
    const rect = map.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = Math.round(rect.width);
    if (MAP_ONLY) {  // schermvullend: zo breed als past in de hoogte van het venster
      const room = window.innerHeight - map.canvas.parentElement.getBoundingClientRect().top - 24;
      w = Math.round(Math.min(map.canvas.parentElement.clientWidth, Math.max(300, room * 2.05)));
      map.canvas.style.width = `${w}px`;
    }
    const h = Math.round(w / 2.05);
    if (w === map.w && h === map.h && dpr === map.dpr) return false;
    map.w = w; map.h = h; map.dpr = dpr;
    map.canvas.width = w * dpr; map.canvas.height = h * dpr;
    map.base = null;
    return true;
  }
  function drawBase() {
    const c = document.createElement("canvas");
    c.width = map.w * map.dpr; c.height = map.h * map.dpr;
    const ctx = c.getContext("2d");
    ctx.scale(map.dpr, map.dpr);
    ctx.fillStyle = "#0f141b";
    ctx.fillRect(0, 0, map.w, map.h);
    // raster om de 30 graden, ingetogen
    ctx.strokeStyle = "rgba(154,164,177,0.08)"; ctx.lineWidth = 1;
    for (let lon = -150; lon < 180; lon += 30) { const [x] = proj(0, lon); ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, map.h); ctx.stroke(); }
    for (let lat = -60; lat <= 60; lat += 30) { const [, y] = proj(lat, 0); ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(map.w, y + .5); ctx.stroke(); }
    if (map.rings) {
      ctx.fillStyle = C.land; ctx.strokeStyle = C.landEdge; ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (const ring of map.rings) {
        ring.forEach(([lon, lat], i) => { const [x, y] = proj(lat, lon); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
        ctx.closePath();
      }
      ctx.fill("evenodd"); ctx.stroke();
    }
    map.base = c;
  }

  function drawMap(nowMs) {
    sizeMap();
    if (!map.w || !map.h) return; // ingeklapt
    if (!map.base) drawBase();
    // De grayline volgt altijd de echte klok, ook bij terugkijken van een oud log.
    const sunMs = Date.now();
    if (!grayAt || Math.abs(sunMs - grayAt) > 30000) drawGrayline(sunMs);
    $("gray-time").textContent = hhmm(sunMs);
    const ctx = map.canvas.getContext("2d");
    ctx.setTransform(map.dpr, 0, 0, map.dpr, 0, 0);
    ctx.clearRect(0, 0, map.w, map.h);
    ctx.drawImage(map.base, 0, 0, map.w, map.h);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(grayCanvas, 0, 0, map.w, map.h);
    // QSO's; oudste eerst zodat nieuwe bovenop liggen. Stations in hetzelfde land liggen op
    // één punt; een kleine vaste spreiding per call maakt ze telbaar.
    const pts = [];
    const r = map.w < 700 ? 2.5 : 3.2;
    ctx.lineWidth = 1;
    for (const q of store.qsos) {
      if (q.lat == null || store.hidden.has(q.band) || store.hiddenModes.has(q.mg)) continue;
      const h = hash(q.call);
      const spread = q.exact ? 0 : 1.6;
      const lat = q.lat + (((h & 1023) / 1023) - 0.5) * 2 * spread;
      const lon = q.lon + ((((h >> 10) & 1023) / 1023) - 0.5) * 2 * spread;
      const [x, y] = proj(lat, lon);
      pts.push({ x, y, q });
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = bandColor(q.band); ctx.fill();
      ctx.strokeStyle = C.surface0; ctx.stroke();
    }
    // nieuwe QSO's (laatste 2 minuten) met een ring
    const fresh = nowMs - 120000;
    for (const p of pts) {
      if (p.q.t < fresh) continue;
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
      ctx.strokeStyle = bandColor(p.q.band); ctx.lineWidth = 1.5; ctx.stroke();
    }
    const st = store.state && store.state.station;
    if (st && st.lat != null) {
      const [x, y] = proj(st.lat, st.lon);
      ctx.lineWidth = 2; ctx.strokeStyle = C.text;
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 10, y); ctx.lineTo(x - 7, y); ctx.moveTo(x + 7, y); ctx.lineTo(x + 10, y);
      ctx.moveTo(x, y - 10); ctx.lineTo(x, y - 7); ctx.moveTo(x, y + 7); ctx.lineTo(x, y + 10); ctx.stroke();
    }
    map.points = pts;
  }

  map.canvas.addEventListener("mousemove", (e) => {
    const rect = map.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const near = map.points.filter((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < 64);
    const tip = $("map-tip");
    if (!near.length) { tip.hidden = true; return; }
    near.sort((a, b) => b.q.t - a.q.t);
    const q = near[0].q;
    const more = near.length > 1 ? `<div class="muted">+${near.length - 1} QSO's hier</div>` : "";
    tip.innerHTML = `<b>${esc(q.call)}</b> <span class="muted">${esc(q.country)}</span><br>` +
      `${esc(q.band)} m ${esc(q.mode)} · ${hhmm(q.t)} UTC · ${esc(q.station || "–")}${more}`;
    tip.hidden = false;
    placeTip(tip, x, y, rect.width);
  });
  map.canvas.addEventListener("mouseleave", () => { $("map-tip").hidden = true; });

  function placeTip(tip, x, y, width) {
    const w = tip.offsetWidth;
    tip.style.left = `${Math.min(width - w - 4, Math.max(4, x + 12))}px`;
    tip.style.top = `${Math.max(4, y - tip.offsetHeight - 10)}px`;
  }
  function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  // ------------------------------------------------------------------- bandknoppen
  function renderChips() {
    const counts = new Map();
    for (const q of store.qsos) counts.set(q.band, (counts.get(q.band) || 0) + 1);
    const bands = [...counts.keys()].sort((a, b) => bandRank(a) - bandRank(b) || a.localeCompare(b));
    const box = $("band-chips");
    const key = bands.join(",");
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = "";
      for (const b of bands) {
        const btn = document.createElement("button");
        btn.className = "chip"; btn.dataset.band = b;
        btn.innerHTML = `<span class="dot" style="background:${bandColor(b)}"></span>${esc(b)} m <span class="n"></span>`;
        btn.addEventListener("click", () => {
          store.hidden.has(b) ? store.hidden.delete(b) : store.hidden.add(b);
          renderChips(); drawMap(nowMs());
        });
        box.appendChild(btn);
      }
    }
    for (const btn of box.children) {
      btn.setAttribute("aria-pressed", String(!store.hidden.has(btn.dataset.band)));
      btn.querySelector(".n").textContent = fmtInt(counts.get(btn.dataset.band));
    }
    // Modes: alleen tonen als er meer dan één in het log zit.
    const modeCounts = new Map();
    for (const q of store.qsos) modeCounts.set(q.mg, (modeCounts.get(q.mg) || 0) + 1);
    const present = MODES.filter((m) => modeCounts.has(m));
    const mbox = $("mode-chips");
    mbox.hidden = present.length < 2;
    if (mbox.dataset.key !== present.join(",")) {
      mbox.dataset.key = present.join(",");
      mbox.innerHTML = "";
      for (const m of present) {
        const btn = document.createElement("button");
        btn.className = "chip"; btn.dataset.mode = m;
        btn.innerHTML = `${m} <span class="n"></span>`;
        btn.addEventListener("click", () => {
          store.hiddenModes.has(m) ? store.hiddenModes.delete(m) : store.hiddenModes.add(m);
          renderChips(); drawMap(nowMs());
        });
        mbox.appendChild(btn);
      }
    }
    for (const btn of mbox.children) {
      btn.setAttribute("aria-pressed", String(!store.hiddenModes.has(btn.dataset.mode)));
      btn.querySelector(".n").textContent = fmtInt(modeCounts.get(btn.dataset.mode));
    }
    $("k-modes").innerHTML = MODES.map((m) => `${fmtInt(modeCounts.get(m) || 0)}<span class="m">${m}</span>`).join("");
  }

  // ------------------------------------------------------------------------ kopregel
  function nowMs() {
    const s = store.activity || store.state;
    return s && s.now ? parseTs(s.now) : Date.now();
  }
  function renderHeader() {
    const s = store.state;
    if (!s) return;
    $("contest").textContent = s.contest.name || s.contest.cabrillo || "Contest-monitor";
    $("call").textContent = s.station.call || "–";
    $("replay").hidden = !s.replay;
    const now = parseTs(s.now);
    $("clock").textContent = hhmm(now);
    $("k-qsos").textContent = fmtInt(s.score.qsos);
    $("k-points").textContent = fmtInt(s.score.points);
    $("k-mults").textContent = fmtInt(s.score.mults);
    $("k-score").textContent = fmtInt(s.score.score);
    const hoursParam = Number(params.get("duur"));
    const hours = hoursParam > 0 ? hoursParam : s.contest.hours;
    const start = parseTs(s.contest.start);
    const elapsed = now - start;
    $("k-elapsed").textContent = dur(elapsed);
    const rate60 = (store.activity ? store.activity.stations : []).reduce((a, b) => a + b.rate60, 0);
    $("k-rate").textContent = fmtInt(rate60);
    if (hours && Number.isFinite(start)) {
      const total = hours * 3600000;
      const left = Math.max(0, total - elapsed);
      $("k-progress").style.width = `${Math.min(100, (elapsed / total) * 100)}%`;
      $("k-remaining").textContent = left > 0 ? `nog ${dur(left)} van ${hours} uur` : `afgelopen (${hours} uur)`;
      const q = s.score.qsos, sc = s.score.score;
      if (q > 0 && sc != null) {
        const proj = Math.round(sc * (q + rate60 * (left / 3600000)) / q);
        $("k-projected").textContent = `≈ ${fmtInt(proj)}`;
        $("k-projected-note").textContent = left > 0 ? "schatting bij de rate van het laatste uur" : "eindstand";
      } else $("k-projected").textContent = "–";
    } else {
      $("k-progress").style.width = "0";
      $("k-remaining").textContent = "duur onbekend (?duur=24 in de URL)";
      $("k-projected").textContent = "–";
    }
  }

  // ------------------------------------------------------------- werkplekken + meldingen
  const stationColors = new Map();
  function stationColor(name) {
    if (!stationColors.has(name)) {
      const i = stationColors.size;
      stationColors.set(name, i < SERIES.length ? SERIES[i] : OTHER);
    }
    return stationColors.get(name);
  }
  // Operatorwissels (Ctrl+O / OPON in Not1MM): per werkplek wie er zit en sinds welk QSO.
  let shifts = new Map();
  function scanOperators() {
    shifts = new Map();
    for (const q of store.qsos) {
      const cur = shifts.get(q.station);
      if (!cur) shifts.set(q.station, { operator: q.operator, since: q.t, changes: 0 });
      else if (q.operator !== cur.operator) Object.assign(cur, { operator: q.operator, since: q.t, changes: cur.changes + 1 });
    }
  }
  function opSince(s) {
    const sh = shifts.get(s.station);
    if (!sh || (!sh.changes && sh.operator === s.operator)) return "";
    // Live gewisseld maar nog geen QSO van de nieuwe operator: "net gewisseld".
    return sh.operator === s.operator ? ` <span class="hint">sinds ${hhmm(sh.since)}</span>` : ` <span class="hint">net gewisseld</span>`;
  }
  function renderOperators(now) {
    const ops = new Map();
    for (const q of store.qsos) {
      const name = q.operator || "(onbekend)";
      const o = ops.get(name) || { name, n: 0, n60: 0, stations: new Set(), last: 0, station: "" };
      o.n++; if (now - q.t <= 3600000) o.n60++;
      o.stations.add(q.station || "(onbekend)"); o.last = q.t; o.station = q.station || "(onbekend)";
      ops.set(name, o);
    }
    const live = new Map((store.activity ? store.activity.stations : []).map((s) => [s.operator, s.station]));
    const rows = [...ops.values()].sort((a, b) => b.last - a.last);
    $("operators").tBodies[0].innerHTML = rows.map((o) => {
      const sh = shifts.get(o.station);
      const seated = live.get(o.name) === o.station && sh && sh.operator === o.name;
      const turn = seated ? `sinds ${hhmm(sh.since)} <span class="hint">(${dur(now - sh.since)} uur)</span>` : `<span class="hint">tot ${hhmm(o.last)}</span>`;
      return `<tr><td><b>${esc(o.name)}</b></td><td>${seated ? `<span class="swatch" style="background:${stationColor(o.station)}"></span>${esc(o.station)}` : `<span class="hint">pauze</span>`}</td>` +
        `<td class="num">${fmtInt(o.n)}</td><td class="num">${fmtInt(o.n60)}</td><td>${turn}</td><td class="hint">${esc([...o.stations].join(", "))}</td></tr>`;
    }).join("") || `<tr><td colspan="6" class="hint">Nog geen QSO's.</td></tr>`;
  }
  function renderStations() {
    scanOperators();
    const a = store.activity;
    if (!a) return;
    const now = parseTs(a.now);
    a.stations.forEach((s) => stationColor(s.station));
    const body = $("stations").tBodies[0];
    body.innerHTML = a.stations.map((s) => {
      const t = parseTs(s.last);
      const ago = Number.isFinite(t) ? Math.round((now - t) / 60000) : null;
      return `<tr><td><span class="swatch" style="background:${stationColor(s.station)}"></span>${esc(s.station || "(onbekend)")}</td>` +
        `<td>${esc(s.operator)}${opSince(s)}</td><td>${esc(bandName(s.band))} m</td><td>${esc(s.mode)}</td>` +
        `<td class="num">${fmtInt(s.rate10)}</td><td class="num">${fmtInt(s.rate60)}</td><td class="num">${fmtInt(s.total)}</td>` +
        `<td>${esc(s.last_call)} <span class="hint">${ago == null ? "" : ago < 1 ? "net" : ago < 60 ? `${ago} min` : `${dur(ago * 60000)} uur`}</span></td></tr>`;
    }).join("") || `<tr><td colspan="8" class="hint">Nog geen QSO's.</td></tr>`;
    renderOperators(now);
    // Meldingen: stil gevallen werkplek, twee werkplekken op dezelfde band en mode.
    const alerts = [];
    const idleMin = Number(params.get("stil")) || 15;
    for (const s of a.stations) {
      const t = parseTs(s.last);
      const quiet = Math.round((now - t) / 60000);
      if (Number.isFinite(t) && quiet > idleMin)
        alerts.push(["warning", "!", `${s.station || "(onbekend)"} heeft al ${quiet < 60 ? `${quiet} minuten` : `${dur(quiet * 60000)} uur`} geen QSO gelogd.`]);
    }
    const onBand = new Map();
    for (const s of a.stations) {
      const t = parseTs(s.last);
      if (!Number.isFinite(t) || now - t > 30 * 60000) continue;
      const key = `${bandName(s.band)} m ${s.mode}`;
      onBand.set(key, [...(onBand.get(key) || []), s.station || "(onbekend)"]);
    }
    for (const [key, list] of onBand) if (list.length > 1)
      alerts.push(["critical", "×", `${list.join(" en ")} zitten allebei op ${key}.`]);
    $("alerts").innerHTML = alerts.map(([cls, icon, text]) => `<li class="${cls}"><span class="icon">${icon}</span>${esc(text)}</li>`).join("");
  }

  // ------------------------------------------------------------------- rate per werkplek
  const rate = { canvas: $("rate"), lines: [], x0: 0, x1: 0 };
  function setupCanvas(canvas, height) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width), h = height;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = "12px system-ui, sans-serif";
    return { ctx, w, h };
  }
  function niceMax(v) { if (v <= 10) return 10; const p = 10 ** Math.floor(Math.log10(v)); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return v; }
  function timeAxis(ctx, x0, x1, left, right, y, h) {
    const span = x1 - x0;
    const step = [600000, 1800000, 3600000, 7200000, 10800000, 21600000].find((s) => span / s <= 8) || 21600000;
    ctx.fillStyle = C.text2; ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (let t = Math.ceil(x0 / step) * step; t <= x1; t += step) {
      const x = left + ((t - x0) / span) * (right - left);
      ctx.fillText(hhmm(t), x, y + 4);
      ctx.strokeStyle = "rgba(154,164,177,0.10)"; ctx.beginPath(); ctx.moveTo(x + .5, y - h); ctx.lineTo(x + .5, y); ctx.stroke();
    }
  }
  function drawRate() {
    const a = store.activity;
    if (!a) return;
    const { ctx, w, h } = setupCanvas(rate.canvas, 220);
    const now = parseTs(a.now);
    const stations = Object.keys(a.series).sort();
    // 10-minuutvakken; de rate op elk vak = QSO's in de 60 minuten ervoor (6 vakken).
    let first = Infinity;
    for (const st of stations) for (const [ts] of a.series[st]) first = Math.min(first, parseTs(ts));
    if (!Number.isFinite(first)) { ctx.fillStyle = C.text2; ctx.fillText("Nog geen QSO's.", 8, 20); rate.lines = []; return; }
    const STEP = 600000;
    const x0 = first, x1 = Math.max(now, first + STEP);
    const lines = stations.map((st) => {
      const counts = new Map(a.series[st].map(([ts, n]) => [parseTs(ts), n]));
      const pts = [];
      for (let t = first; t <= x1; t += STEP) {
        let n = 0;
        for (let k = 0; k < 6; k++) n += counts.get(t - k * STEP) || 0;
        pts.push([Math.min(t + STEP, x1), n]);
      }
      return { station: st, color: stationColor(st), pts };
    });
    const max = niceMax(Math.max(1, ...lines.flatMap((l) => l.pts.map((p) => p[1]))));
    const left = 40, right = w - 70, top = 10, bottom = h - 22;
    ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillStyle = C.text2;
    for (let i = 0; i <= 4; i++) {
      const val = (max * i) / 4, y = bottom - (val / max) * (bottom - top);
      ctx.fillText(fmtInt(val), left - 6, y);
      ctx.strokeStyle = i ? "rgba(154,164,177,0.10)" : C.line; ctx.beginPath(); ctx.moveTo(left, y + .5); ctx.lineTo(right, y + .5); ctx.stroke();
    }
    timeAxis(ctx, x0, x1, left, right, bottom, bottom - top);
    const X = (t) => left + ((t - x0) / (x1 - x0 || 1)) * (right - left);
    const Y = (n) => bottom - (n / max) * (bottom - top);
    ctx.lineWidth = 2; ctx.lineJoin = "round";
    for (const l of lines) {
      ctx.strokeStyle = l.color; ctx.beginPath();
      l.pts.forEach(([t, n], i) => (i ? ctx.lineTo(X(t), Y(n)) : ctx.moveTo(X(t), Y(n))));
      ctx.stroke();
    }
    // Namen aan het eind van de lijn (tot 4 lijnen), zonder overlap.
    if (lines.length <= 4) {
      const ends = lines.map((l) => ({ l, y: Y(l.pts[l.pts.length - 1][1]) })).sort((p, q) => p.y - q.y);
      for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
      ctx.textAlign = "left"; ctx.fillStyle = C.text;
      for (const e of ends) ctx.fillText(e.l.station || "(onbekend)", right + 6, Math.min(bottom - 10, e.y));
    }
    $("rate-legend").innerHTML = lines.map((l) => `<span><span class="swatch" style="background:${l.color}"></span>${esc(l.station || "(onbekend)")}</span>`).join("");
    Object.assign(rate, { lines, x0, x1, left, right, top, bottom, X, Y });
  }
  rate.canvas.addEventListener("mousemove", (e) => {
    if (!rate.lines.length) return;
    const rect = rate.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (x < rate.left || x > rate.right) { $("rate-tip").hidden = true; return; }
    const t = rate.x0 + ((x - rate.left) / (rate.right - rate.left)) * (rate.x1 - rate.x0);
    const rows = rate.lines.map((l) => {
      let best = l.pts[0];
      for (const p of l.pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
      return [l, best];
    });
    drawRate();
    const ctx = rate.canvas.getContext("2d");
    const xs = rate.X(rows[0][1][0]);
    ctx.strokeStyle = C.text2; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xs + .5, rate.top); ctx.lineTo(xs + .5, rate.bottom); ctx.stroke();
    for (const [l, p] of rows) { ctx.beginPath(); ctx.arc(rate.X(p[0]), rate.Y(p[1]), 4, 0, Math.PI * 2); ctx.fillStyle = l.color; ctx.fill(); ctx.strokeStyle = C.surface1; ctx.lineWidth = 2; ctx.stroke(); }
    const tip = $("rate-tip");
    tip.innerHTML = `<b>${hhmm(rows[0][1][0])} UTC</b><br>` + rows.map(([l, p]) => `<span class="swatch" style="background:${l.color}"></span>${esc(l.station || "(onbekend)")}: ${fmtInt(p[1])}/uur`).join("<br>");
    tip.hidden = false; placeTip(tip, x, e.clientY - rect.top, rect.width);
  });
  rate.canvas.addEventListener("mouseleave", () => { $("rate-tip").hidden = true; drawRate(); });

  // ------------------------------------------------------------------ banden per uur
  const RAMP = ["#0e3d7e", "#0f4a96", "#1757ac", "#1b64be", "#2370cd", "#257de0", "#338ced", "#519ced", "#6aabf1", "#84b9f3", "#9dc8f7", "#b6d5f8", "#cce3fd"];
  const heat = { canvas: $("bands"), cells: [] };
  function drawBands() {
    const a = store.activity;
    if (!a) return;
    const byBand = new Map();
    for (const [raw, list] of Object.entries(a.band_hours)) {
      const b = bandName(raw);
      const m = byBand.get(b) || new Map();
      for (const [ts, n] of list) { const t = parseTs(ts); m.set(t, (m.get(t) || 0) + n); }
      byBand.set(b, m);
    }
    const bands = [...byBand.keys()].sort((x, y) => bandRank(x) - bandRank(y) || x.localeCompare(y));
    const height = Math.max(80, 28 + bands.length * 24);
    const { ctx, w } = setupCanvas(heat.canvas, height);
    heat.canvas.style.height = `${height}px`;
    if (!bands.length) { ctx.fillStyle = C.text2; ctx.fillText("Nog geen QSO's.", 8, 20); heat.cells = []; return; }
    let first = Infinity, last = -Infinity, max = 1;
    for (const m of byBand.values()) for (const [t, n] of m) { first = Math.min(first, t); last = Math.max(last, t); max = Math.max(max, n); }
    last = Math.max(last, Math.floor(parseTs(a.now) / 3600000) * 3600000);
    const hours = Math.min(72, Math.round((last - first) / 3600000) + 1);
    first = last - (hours - 1) * 3600000;
    const left = 44, right = w - 4, top = 4, rowH = 24;
    const cw = (right - left) / hours;
    const cells = [];
    ctx.textBaseline = "middle";
    bands.forEach((b, r) => {
      const y = top + r * rowH;
      ctx.fillStyle = C.text; ctx.textAlign = "right"; ctx.fillText(`${b} m`, left - 8, y + rowH / 2);
      for (let i = 0; i < hours; i++) {
        const t = first + i * 3600000, n = byBand.get(b).get(t) || 0;
        const x = left + i * cw;
        ctx.fillStyle = n ? RAMP[Math.min(RAMP.length - 1, Math.floor((n / max) * (RAMP.length - 1)))] : C.surface2;
        ctx.beginPath(); ctx.roundRect(x + 1, y + 1, Math.max(1, cw - 2), rowH - 2, 3); ctx.fill();
        cells.push({ x, y, w: cw, h: rowH, band: b, t, n });
      }
    });
    timeAxis(ctx, first, first + hours * 3600000, left, right, top + bands.length * rowH, 0);
    Object.assign(heat, { cells });
  }
  heat.canvas.addEventListener("mousemove", (e) => {
    const rect = heat.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const c = heat.cells.find((k) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h);
    const tip = $("bands-tip");
    if (!c) { tip.hidden = true; return; }
    tip.innerHTML = `<b>${esc(c.band)} m</b> · ${hhmm(c.t)}–${hhmm(c.t + 3600000)} UTC<br>${fmtInt(c.n)} QSO's`;
    tip.hidden = false; placeTip(tip, x, y, rect.width);
  });
  heat.canvas.addEventListener("mouseleave", () => { $("bands-tip").hidden = true; });

  // ------------------------------------------------------------------ laatste QSO's
  let lastShown = 0;
  function renderLast() {
    const rows = store.qsos.slice(-15).reverse();
    $("last").tBodies[0].innerHTML = rows.map((q) =>
      `<tr class="${q.rowid > lastShown && lastShown ? "fresh" : ""}"><td>${hhmm(q.t)}</td><td><b>${esc(q.call)}</b></td>` +
      `<td><span class="swatch" style="background:${bandColor(q.band)}"></span>${esc(q.band)} m</td><td>${esc(q.mode)}</td>` +
      `<td class="country" title="${esc(q.country)}">${esc(q.country)}</td><td title="${esc(q.operator)}">${esc(q.station)}</td></tr>`).join("") ||
      `<tr><td colspan="6" class="hint">Nog geen QSO's.</td></tr>`;
    lastShown = store.qsos.length ? store.qsos[store.qsos.length - 1].rowid : 0;
  }

  // -------------------------------------------------------------------------- peilen
  async function loadQsos() {
    for (let i = 0; i < 50; i++) {
      const d = await getJSON(`/api/qsos?after=${store.lastRowid}`);
      for (const r of d.rows) {
        store.qsos.push({ rowid: r[0], t: parseTs(r[1]), call: r[2], band: bandName(r[3]), mode: r[4], mg: modeGroup(r[4]), operator: r[5],
          station: r[6], lat: r[7], lon: r[8], continent: r[9], country: r[10] });
      }
      store.lastRowid = d.last;
      if (!d.more) break;
    }
  }
  async function tick() {
    try {
      const [state, activity] = await Promise.all([getJSON("/api/state"), getJSON("/api/activity")]);
      // Minder QSO's dan we hebben (andere contest, log gewist): opnieuw beginnen.
      if (store.state && (state.score.qsos < store.qsos.length || state.contest.cabrillo !== store.state.contest.cabrillo)) {
        store.qsos = []; store.lastRowid = 0; lastShown = 0;
      }
      store.state = state; store.activity = activity;
      await loadQsos();
      store.online = true;
    } catch (err) {
      store.online = false;
      console.warn(err);
    }
    $("offline").hidden = store.online;
    render();
    setTimeout(tick, POLL_MS);
  }
  let arranged = false;
  function render() {
    renderHeader(); renderChips(); renderStations(); renderLast();
    drawMap(nowMs()); drawRate(); drawBands();
    if (!arranged && store.activity) { arranged = true; arrange(); drawMap(nowMs()); drawRate(); drawBands(); }
  }

  // Elke 30 seconden de kaart opnieuw tekenen, ook als er geen nieuwe QSO's binnenkomen.
  setInterval(() => drawMap(nowMs()), 30000);
  window.addEventListener("resize", () => { if (sizeMap()) render(); });
  fetch("/static/world.json").then((r) => r.json()).then((w) => { map.rings = w.rings; map.base = null; drawMap(nowMs()); })
    .catch((e) => console.warn("wereldkaart", e));
  window.__monitor = { store, subsolar, bandName, render };
  tick();
})();
