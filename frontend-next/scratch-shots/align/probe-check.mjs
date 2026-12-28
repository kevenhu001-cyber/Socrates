import { chromium } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(2500);
const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{});
await p.locator('button[aria-label*="navigation" i]').first().click().catch(()=>{});
await p.waitForTimeout(1200);
const out = await p.evaluate(() => {
  const dlg = document.querySelector('section[class*=drawer__dialog]');
  const s = dlg ? getComputedStyle(dlg) : null;
  const root = getComputedStyle(document.documentElement);
  const navLink = dlg?.querySelector('a[class*=navLink]');
  return {
    bgToken: root.getPropertyValue('--background'),
    dlgInlineBg: dlg?.style.backgroundColor,
    dlgInlinePadding: dlg?.style.padding,
    dlgComputedPadding: s?.padding,
    dlgComputedBg: s?.backgroundColor,
    dlgCls: dlg?.className,
    navLinkH: navLink ? getComputedStyle(navLink).height : null,
    navLinkCls: navLink?.className,
  };
});
console.log(JSON.stringify(out,null,1));
await b.close();
