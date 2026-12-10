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
const out = await chip.evaluate((el) => {
  const chain = [];
  let node = el;
  for (let i = 0; i < 4 && node; i++) {
    const cs = getComputedStyle(node);
    const r = node.getBoundingClientRect();
    chain.push({
      cls: (node.className.baseVal ?? node.className)?.toString().slice(0, 80),
      display: cs.display, h: Math.round(r.height * 100) / 100,
      cssH: cs.height, minH: cs.minHeight, maxH: cs.maxHeight,
      alignItems: cs.alignItems, overflow: cs.overflow, flexShrink: cs.flexShrink,
      transform: cs.transform,
    });
    node = node.parentElement;
  }
  const label = el.querySelector('.mantine-Button-label');
  const lcs = getComputedStyle(label);
  const inner = label.parentElement;
  const ics = getComputedStyle(inner);
  return {
    chain,
    label: { display: lcs.display, height: lcs.height, minH: lcs.minHeight, maxH: lcs.maxHeight, lineHeight: lcs.lineHeight, overflow: lcs.overflow, alignSelf: lcs.alignSelf, flexShrink: lcs.flexShrink, flexBasis: lcs.flexBasis },
    inner: { display: ics.display, height: ics.height, alignItems: ics.alignItems, overflow: ics.overflow, h: inner.getBoundingClientRect().height },
  };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
