import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 415, height: 770 } });
await page.addInitScript(() => {
  localStorage.setItem('socrates-web-chat-options', JSON.stringify({ state: { modelId: null, mode: 'tutor', reasoning: 'auto', speed: 'standard', directive: null }, version: 0 }));
  localStorage.setItem('socrates-cookie-consent', 'accepted');
});
await page.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
const chip = page.locator('[class*="learningChip"]').first();
const m = await chip.evaluate((el) => {
  const label = el.querySelector('.mantine-Button-label');
  const lr = label.getBoundingClientRect();
  const cs = getComputedStyle(label);
  return {
    labelH: Math.round(lr.height * 100) / 100, lineHeight: cs.lineHeight, trim: cs.textBoxTrim, edge: cs.textBoxEdge,
    clipV: label.scrollHeight > label.clientHeight + 0.5, text: label.textContent,
  };
});
console.log(JSON.stringify(m));
await chip.screenshot({ path: 'chip-final.png' });
await browser.close();
