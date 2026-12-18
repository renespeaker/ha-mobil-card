// Vorschau-Bilder mit Beispieldaten im iPhone-Format: node test/preview.mjs → docs/vorschau*.png
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const card = readFileSync('dist/ha-mobil-card.js', 'utf8');
const fixture = readFileSync('test/fixture.mjs', 'utf8').replace(/^export /gm, '');
const out = process.env.OUT || 'docs';
const shots = [
  [`${out}/vorschau.png`, { dark: false }, '', true],
  [`${out}/vorschau-dunkel.png`, { dark: true }, '', true],
  [`${out}/vorschau-offen.png`, { dark: false, open: true }, '', false],
  [`${out}/vorschau-klingel.png`, { dark: true }, '#klingel', false],
];
const browser = await chromium.launch();
for (const [file, opts, hash, full] of shots) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: Number(process.env.DSF || 2), timezoneId: 'Europe/Berlin', locale: 'de-DE', hasTouch: true });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && console.log('Browser:', m.text()));
  page.on('pageerror', (e) => console.log('Fehler:', e.message));
  await page.goto(`data:text/html,<html><body style="margin:0"></body></html>`);
  await page.evaluate((h) => { if (h) history.replaceState(null, '', h); }, hash);
  await page.setContent(`<html><head><meta name="viewport" content="width=device-width"></head><body style="margin:0;background:${opts.dark ? '#0F1418' : '#F2F4F6'}">
    <script>${card}</script><script>${fixture}
    const el = document.createElement('ha-mobil-card');
    el._now = () => NOW.getTime();
    el.setConfig(CONFIG);
    window.__hass = makeHass(${JSON.stringify(opts)});
    el.hass = window.__hass;
    document.body.appendChild(el);
    el.hass = window.__hass;
    ${hash ? "setTimeout(() => el._openOver('ring'), 50);" : ''}
    </script></body></html>`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: file, fullPage: full });
  await ctx.close();
  console.log(file);
}
await browser.close();
