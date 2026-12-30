// Regenera los PNG a partir de public/icon.svg (requiere Playwright).
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
(async () => {
  const b = await chromium.launch();
  const svg = readFileSync('public/icon.svg', 'utf8');
  for (const [name, s] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) {
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<style>body{margin:0}svg{display:block;width:${s}px}</style>${svg}`);
    await p.screenshot({ path: `public/${name}.png` });
  }
  await b.close();
})();
