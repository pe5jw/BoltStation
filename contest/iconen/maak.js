// Maakt de .ico- en .png-bestanden uit de SVG's in deze map (alleen nodig als een SVG verandert).
//   node contest/iconen/maak.js        (heeft Playwright met Chromium nodig)
// <app>-klein.svg is dezelfde tekening met minder en dikkere vormen, voor 16 t/m 32 pixels.
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");

const APPS = ["not1mm-plus", "renfield-plus", "boltcluster", "boltsimbridge", "bolttrxsim", "boltvoice"];
const SIZES = [16, 24, 32, 48, 64, 128, 256];
// de webschermen gebruiken de SVG als favicon
const WEB = {
  "boltcluster": "../boltcluster/boltcluster/icon.svg",
  "renfield-plus": "../renfield/plus/src/renfield_plus/monitor/static/icon.svg",
};
const here = (f) => path.join(__dirname, f);

function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = size % 256;      // 0 betekent 256
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const app of APPS) {
    const pngs = [];
    for (const size of SIZES) {
      const svg = fs.readFileSync(here(size <= 32 ? `${app}-klein.svg` : `${app}.svg`)).toString("base64");
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<body style="margin:0"><img style="display:block" width="${size}" height="${size}" src="data:image/svg+xml;base64,${svg}">`);
      await page.evaluate(() => document.images[0].decode());
      pngs.push({ size, data: await page.screenshot({ omitBackground: true }) });
    }
    fs.writeFileSync(here(`${app}.ico`), ico(pngs));
    fs.writeFileSync(here(`${app}.png`), pngs.at(-1).data);
    if (WEB[app]) fs.copyFileSync(here(`${app}.svg`), here(WEB[app]));
    console.log(app);
  }
  await browser.close();
})();
