// Renders the SVG diagram sections in diagrams.html to PNGs under docs/diagrams/.
// Run from the project root so `playwright` resolves from node_modules.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const HTML = 'file:///tmp/opencode/report-tool/diagrams.html';
const outDir = path.resolve('docs/diagrams');
fs.mkdirSync(outDir, { recursive: true });

const ids = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10'];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({
  viewport: { width: 1500, height: 1400 },
  deviceScaleFactor: 2, // 2x for crisp DOCX embedding
});

await page.goto(HTML, { waitUntil: 'load' });
await page.waitForTimeout(400);

for (const id of ids) {
  const el = page.locator('#' + id);
  await el.scrollIntoViewIfNeeded();
  await el.screenshot({ path: path.join(outDir, `${id}.png`) });
  console.log('rendered', id, '->', path.join(outDir, `${id}.png`));
}

await browser.close();
console.log('done');
