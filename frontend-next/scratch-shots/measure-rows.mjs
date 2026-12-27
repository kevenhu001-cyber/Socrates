import { chromium } from 'playwright';
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
await pg.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
await pg.waitForTimeout(1200);
const out = await pg.evaluate(() => {
  const all = [...document.querySelectorAll('*')];
  const byText = (t) => all.find(e => e.children.length === 0 && e.textContent?.trim().includes(t));
  const recent = byText('Local demo')?.closest('a');
  const before = recent ? getComputedStyle(recent, '::before') : null;
  const li = recent?.closest('li,div');
  const liBefore = li ? getComputedStyle(li, '::before') : null;
  const navLink = byText('Images')?.closest('a,button');
  const navBefore = navLink ? getComputedStyle(navLink, '::before') : null;
  const grp = recent?.closest('ul');
  return {
    recentBefore: before && { bg: before.backgroundColor, radius: before.borderRadius, color: before.color },
    liBefore: liBefore && { bg: liBefore.backgroundColor, radius: liBefore.borderRadius },
    recentLi: li && { r: li.getBoundingClientRect().height, radius: getComputedStyle(li).borderRadius, cls: li.className.slice(0,80) },
    navColor: navLink && getComputedStyle(navLink).color,
    navBefore: navBefore && { bg: navBefore.backgroundColor, radius: navBefore.borderRadius },
    navRadius: navLink && getComputedStyle(navLink).borderRadius,
    navHeight: navLink && navLink.getBoundingClientRect().height,
    ulGap: grp && getComputedStyle(grp).gap,
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
