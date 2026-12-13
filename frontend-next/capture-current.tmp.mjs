import { chromium } from 'playwright';

const browser = await chromium.launch();
for (const mobile of [false, true]) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1024, height: 720 },
    colorScheme: 'dark',
    locale: 'zh-CN',
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  await page.goto('http://localhost:5180/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  const cookies = page.getByRole('button', { name: /Essential cookies only|仅必需/ });
  if (await cookies.count()) await cookies.first().click().catch(() => {});
  await page.waitForTimeout(300);
  const prefix = mobile ? 'current-mobile' : 'current-desktop';
  await page.screenshot({ path: `${prefix}-zh-home.png` });
  const effort = page.getByRole('button', { name: /思考强度|Reasoning effort/ }).first();
  console.log(prefix, 'effort buttons', await effort.count());
  if (await effort.count()) {
    await effort.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${prefix}-zh-effort.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }
  const plus = page.getByRole('button', { name: /工具与附件|Tools and attachments/ }).first();
  console.log(prefix, 'plus buttons', await plus.count());
  if (await plus.count()) {
    await plus.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${prefix}-zh-plus.png` });
  }
  await context.close();
}
await browser.close();
