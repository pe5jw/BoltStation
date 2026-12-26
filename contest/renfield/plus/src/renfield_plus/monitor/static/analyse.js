/* Loganalyse voor Renfield-plus: vraagt elke 5 s de cijfers op en tekent tabellen en een staafdiagram.
 * Namen en calls komen van het netwerk en gaan daarom altijd via textContent de pagina in. */
"use strict";
(() => {
  const POLL_MS = 5000;
  const SVG = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const int = (n) => (n == null ? "–" : Number(n).toLocaleString("nl-NL"));
  const pct = (part, all) => (all ? `${Math.round((100 * part) / all)}%` : "–");
  const time = (ts) => (ts ? ts.slice(11, 16) : "–");
  const day = (ts) => `${ts.slice(8, 10)}-${ts.slice(5, 7)}`;
  const dur = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
  const NO_NAME = "(leeg)";
  const METRICS = { qsos: "QSO's", points: "punten", mults: "nieuwe multipliers" };

  const form = $("filters");
  const params = new URLSearchParams(location.search);
  let metric = METRICS[params.get("toon")] ? params.get("toon") : "qsos";
  let report = null;
  let asked = 0;

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  // Kolommen: [kop, functie(rij) -> tekst, uitleg]. De eerste kolom is de naam, de rest zijn getallen.
  function table(id, columns, rows, empty = "Nog geen QSO's") {
    const head = el("tr");
    for (const [title, , hint, left] of columns) {
      const th = el("th", title, left || title === columns[0][0] ? "" : "num");
      th.scope = "col";
      if (hint) th.title = hint;
      head.append(th);
    }
    const body = el("tbody");
    for (const row of rows) {
      const tr = el("tr");
      columns.forEach(([, value, , left], i) => {
        const td = el("td", value(row), left || i === 0 ? "" : "num");
        if (row.open) td.classList.add("open");
        tr.append(td);
      });
      body.append(tr);
    }
    if (!rows.length) {
      const td = el("td", empty, "muted");
      td.colSpan = columns.length;
      const tr = el("tr");
      tr.append(td);
      body.append(tr);
    }
    const thead = el("thead");
    thead.append(head);
    $(id).replaceChildren(thead, body);
  }

  const mults = (columns) => columns.filter((c) => c[0] !== "Mults" || report.has_mults);
  const COUNTS = [
    ["QSO's", (r) => int(r.qsos)],
    ["Punten", (r) => int(r.points)],
    ["Mults", (r) => int(r.mults), "Multipliers die deze groep als eerste binnenhaalde"],
  ];
  const DETAIL = [
    ...COUNTS,
    ["Laatste 60 min", (r) => int(r.last60)],
    ["Actief", (r) => dur(r.active), "Uren en minuten, zonder stiltes van 30 minuten of langer"],
    ["QSO's per uur", (r) => int(r.rate), "Gemiddeld over de actieve tijd"],
    ["Beste uur", (r) => (r.best ? `${int(r.best)} (${time(r.best_from)})` : "–"), "Meeste QSO's in 60 minuten, met de begintijd"],
    ["Run", (r) => pct(r.run, r.qsos), "Deel van de QSO's in Run; de rest is S&P"],
    ["Landen", (r) => int(r.countries)],
    ["Dubbel", (r) => int(r.dupes)],
    ["Bandwissels", (r) => int(r.changes)],
  ];

  function kpis(total) {
    const items = [
      ["QSO's", int(total.qsos)], ["Punten", int(total.points)],
      ...(report.has_mults ? [["Multipliers", int(total.mults)]] : []),
      ["Laatste 60 min", int(total.last60)],
      ["Beste uur", int(total.best), total.best_from ? `vanaf ${time(total.best_from)} UTC` : ""],
      ["Run", pct(total.run, total.qsos)], ["Dubbel", pct(total.dupes, total.qsos)],
    ];
    $("kpis").replaceChildren(...items.map(([label, value, unit]) => {
      const kpi = el("div", null, "kpi");
      kpi.append(el("span", label, "label"), el("span", value, "value"));
      if (unit) kpi.append(el("span", unit, "unit"));
      return kpi;
    }));
  }

  function svg(tag, attributes, text) {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text != null) node.textContent = text;
    return node;
  }

  function niceStep(max) {
    const raw = Math.max(1, max / 4);
    const power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw);
  }

  function drawHours() {
    const root = $("hours");
    const rows = report.hours;
    const width = root.clientWidth || 800, height = 230;
    const left = 44, right = 8, top = 18, bottom = 36;
    root.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const max = Math.max(1, ...rows.map((r) => r[metric]));
    const step = niceStep(max);
    const ceil = Math.ceil(max / step) * step;
    const y = (n) => height - bottom - (n / ceil) * (height - top - bottom);
    const nodes = [];
    for (let n = 0; n <= ceil; n += step) {
      nodes.push(svg("line", { class: "grid-line", x1: left, x2: width - right, y1: y(n), y2: y(n) }));
      nodes.push(svg("text", { x: left - 6, y: y(n) + 4, "text-anchor": "end" }, int(n)));
    }
    const slot = (width - left - right) / Math.max(1, rows.length);
    const bar = Math.max(1, Math.min(24, slot - 2));
    const every = [1, 2, 3, 4, 6, 12, 24].find((n) => n * slot >= 26) || 24;
    const highest = rows.findIndex((r) => r[metric] === max);
    rows.forEach((row, i) => {
      const x = left + i * slot, mid = x + slot / 2, value = row[metric];
      const hour = Number(row.hour.slice(11, 13));
      if (value) {
        const h = y(0) - y(value), r = Math.min(4, bar / 2, h);
        const a = mid - bar / 2;
        nodes.push(svg("path", { class: "bar", d: `M${a},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}v${h - r}z` }));
        if (i === highest) nodes.push(svg("text", { class: "value", x: mid, y: y(value) - 5, "text-anchor": "middle" }, int(value)));
      }
      if (hour % every === 0) nodes.push(svg("text", { x: mid, y: height - 20, "text-anchor": "middle" }, row.hour.slice(11, 13)));
      if (hour === 0 || i === 0) nodes.push(svg("text", { x: mid, y: height - 5, "text-anchor": "middle" }, day(row.hour)));
      const hit = svg("rect", { class: "hit", x, y: top, width: slot, height: height - top - bottom });
      hit.addEventListener("pointerenter", () => showTip(row, mid));
      nodes.push(hit);
    });
    if (!rows.length) nodes.push(svg("text", { x: width / 2, y: height / 2, "text-anchor": "middle" }, "Nog geen QSO's"));
    root.setAttribute("aria-label", `${METRICS[metric]} per uur, hoogste ${int(rows.length ? max : 0)}`);
    root.replaceChildren(...nodes);
  }

  function showTip(row, x) {
    const tip = $("tip");
    const list = (counts) => Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k || NO_NAME} ${n}`).join(", ");
    const lines = [`${int(row.qsos)} QSO's, ${int(row.points)} punten${report.has_mults ? `, ${int(row.mults)} nieuwe mults` : ""}`];
    if (row.qsos) lines.push(`Run ${pct(row.run, row.qsos)}`, `Band: ${list(row.bands)}`, `Operator: ${list(row.operators)}`);
    tip.replaceChildren(el("b", `${day(row.hour)} ${time(row.hour)} UTC`), ...lines.map((line) => el("div", line)));
    tip.hidden = false;
    const room = tip.parentElement.clientWidth - tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(room, x + 12))}px`;
    tip.style.top = "20px";
  }

  // Eén kleur, van donker (weinig) naar licht (veel), met het getal erin.
  const HEAT = ["#123b75", "#1757ac", "#1b64be", "#338ced", "#84b9f3", "#cce3fd"];
  function drawHeat() {
    const operators = report.operators.map((r) => r.operator);
    const max = Math.max(1, ...report.hours.flatMap((h) => Object.values(h.operators)));
    const head = el("tr");
    head.append(el("th", ""));
    for (const h of report.hours) {
      const th = el("th", h.hour.slice(11, 13));
      th.scope = "col";
      th.title = `${day(h.hour)} ${time(h.hour)} UTC`;
      head.append(th);
    }
    const rows = operators.map((name) => {
      const tr = el("tr");
      const th = el("th", name || NO_NAME);
      th.scope = "row";
      tr.append(th);
      for (const h of report.hours) {
        const n = h.operators[name] || 0;
        const td = el("td", n || "");
        if (n) {
          const i = Math.min(HEAT.length - 1, Math.floor((n / max) * HEAT.length));
          td.style.background = HEAT[i];
          td.style.color = i >= 3 ? "#0d1015" : "#fff";
        }
        td.title = `${name || NO_NAME}, ${day(h.hour)} ${time(h.hour)} UTC: ${n} QSO's`;
        tr.append(td);
      }
      return tr;
    });
    $("heat").replaceChildren(head, ...rows);
  }

  function options() {
    for (const select of form.querySelectorAll("select")) {
      const chosen = select.value || params.get(select.name) || "";
      const names = ["", ...report.options[select.name]];
      if (chosen && !names.includes(chosen)) names.push(chosen);
      const same = names.length === select.options.length && names.every((n, i) => select.options[i].value === n);
      if (!same) select.replaceChildren(...names.map((n) => new Option(n || "alle", n)));
      select.value = chosen;
    }
  }

  function render() {
    $("contest").textContent = report.contest ? `Loganalyse: ${report.contest}` : "Loganalyse";
    $("clock").textContent = `${day(report.now)} ${report.now.slice(11, 19)}`;
    $("replay").hidden = !report.replay;
    $("mult-note").textContent = report.has_mults
      ? "Een multiplier telt bij wie hem als eerste werkte." : "Voor deze contest kan Renfield-plus de multipliers niet per QSO toewijzen.";
    document.querySelector('[data-metric="mults"]').hidden = !report.has_mults;
    if (metric === "mults" && !report.has_mults) metric = "qsos";
    for (const chip of document.querySelectorAll("#metric .chip")) chip.setAttribute("aria-pressed", String(chip.dataset.metric === metric));
    options();
    kpis(report.total);
    drawHours();
    drawHeat();
    table("operators", mults([["Operator", (r) => r.operator || NO_NAME], ...DETAIL]), report.operators);
    table("stations", mults([["Werkplek", (r) => r.station || NO_NAME], ...DETAIL]), report.stations);
    table("bandmodes", mults([["Band", (r) => r.band], ["Mode", (r) => r.mode, "", true], ...COUNTS,
      ["Run", (r) => pct(r.run, r.qsos)], ["Landen", (r) => int(r.countries)], ["Dubbel", (r) => int(r.dupes)]]), report.bands);
    table("continents", mults([["Continent", (r) => r.continent || NO_NAME], ...COUNTS,
      ["Deel", (r) => pct(r.qsos, report.total.qsos)]]), report.continents);
    table("countries", [["Land", (r) => r[0]], ["QSO's", (r) => int(r[1])], ["Deel", (r) => pct(r[1], report.total.qsos)]], report.countries);
    table("pauses", [["Werkplek", (r) => r.station || NO_NAME], ["Van", (r) => `${day(r.from)} ${time(r.from)}`, "", true],
      ["Tot", (r) => (r.open ? "nu nog stil" : time(r.to)), "", true], ["Duur", (r) => dur(r.minutes)],
      ["Operator", (r) => (r.open || r.before === r.after ? r.before || NO_NAME : `${r.before || NO_NAME}, daarna ${r.after || NO_NAME}`), "", true]],
    report.pauses.map((r) => ({ ...r, open: !r.to })), "Geen pauzes");
  }

  async function load() {
    const mine = ++asked;
    const query = new URLSearchParams([...new FormData(form)].filter(([, value]) => value));
    if (!report) for (const name of ["station", "operator", "band", "mode"]) if (params.get(name)) query.set(name, params.get(name));
    try {
      const response = await fetch(`/api/analysis?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const answer = await response.json();
      if (mine !== asked) return; // intussen is er een ander filter gekozen
      report = answer;
      render();
      for (const name of [...params.keys()]) if (name !== "toon") params.delete(name);
      $("offline").hidden = true;
    } catch (error) {
      if (mine === asked) $("offline").hidden = false;
      console.warn(error);
    }
  }

  form.addEventListener("change", load);
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("reset", (event) => {
    event.preventDefault();
    for (const select of form.querySelectorAll("select")) select.value = "";
    load();
  });
  $("metric").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-metric]");
    if (!chip || !report) return;
    metric = chip.dataset.metric;
    $("tip").hidden = true;
    render();
  });
  $("hours").addEventListener("pointerleave", () => { $("tip").hidden = true; });
  window.addEventListener("resize", () => { if (report) drawHours(); });

  (async function poll() {
    if (!document.hidden) await load();
    setTimeout(poll, POLL_MS);
  })();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
})();
